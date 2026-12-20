-- Heartways Business Tracker: initial schema
-- Money: numeric(14,2) INR; foreign prices numeric(14,4); exchange rates numeric(14,6); quantities numeric(12,3).
-- Financial records are never deleted by the app: corrections are audited updates, cancellations or reversal entries.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.user_role as enum ('owner', 'staff');
create type public.currency_code as enum ('INR', 'USD');
create type public.marketplace as enum ('amazon_com', 'amazon_in', 'alibaba', 'aliexpress', 'ebay', 'other');
create type public.order_status as enum (
  'order_received', 'quotation_confirmed', 'procurement_pending', 'partially_purchased', 'fully_purchased',
  'in_transit', 'delivered', 'invoice_generated', 'invoice_sent', 'partially_paid', 'completed', 'cancelled'
);
create type public.purchase_status as enum ('ordered', 'received', 'cancelled');
create type public.shipment_status as enum ('draft', 'in_transit', 'arrived', 'finalised');
create type public.tax_type as enum ('inter_state', 'intra_state', 'none');
create type public.invoice_status as enum ('draft', 'issued', 'sent', 'cancelled');
create type public.payment_kind as enum ('payment', 'reversal', 'adjustment');

-- ---------------------------------------------------------------------------
-- Users / roles
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  role public.user_role not null default 'staff',
  -- Staff permission switches, e.g. {"finance": true, "settings": false}
  permissions jsonb not null default '{}'::jsonb,
  active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.is_active_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active);
$$;

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active and role = 'owner');
$$;

create or replace function public.has_permission(perm text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and active
      and (role = 'owner' or coalesce((permissions ->> perm)::boolean, false))
  );
$$;

-- The very first account becomes the active owner. Every later sign-up is an INACTIVE staff
-- account until the owner switches it on in User Management.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  first_user boolean;
begin
  perform pg_advisory_xact_lock(hashtext('heartways_first_user'));
  select not exists (select 1 from public.profiles) into first_user;
  insert into public.profiles (id, email, full_name, role, active)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)),
    case when first_user then 'owner'::public.user_role else 'staff'::public.user_role end,
    first_user
  );
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Settings (single row)
-- ---------------------------------------------------------------------------
create table public.company_settings (
  id smallint primary key default 1 check (id = 1),
  company_name text not null default '',
  address text not null default '',
  city text default '',
  state text default '',
  state_code text default '' check (state_code = '' or state_code ~ '^[0-9]{2}$'),
  pincode text default '',
  gstin text default '',
  pan text default '',
  phone text default '',
  email text default '',
  logo_url text,
  signature_url text,
  bank_name text default '',
  bank_account_name text default '',
  bank_account_no text default '',
  bank_ifsc text default '',
  bank_branch text default '',
  payable_at text default '',
  default_currency public.currency_code not null default 'INR',
  default_gst_rate numeric(5,2) not null default 18 check (default_gst_rate >= 0 and default_gst_rate <= 100),
  fy_start_month smallint not null default 4 check (fy_start_month between 1 and 12),
  invoice_number_pattern text not null default '{FY}/{SERIES}/{SEQ}',
  invoice_seq_padding smallint not null default 0 check (invoice_seq_padding between 0 and 6),
  invoice_terms text not null default '',
  default_payment_terms text not null default '100% After Delivery',
  default_payment_days integer not null default 30,
  default_transport_mode text not null default 'Courier',
  exchange_rate_provider text not null default 'frankfurter',
  exchange_rate_api_key_note text default '', -- keys themselves belong in server env vars, never here
  rounding_mode text not null default 'half_up',
  default_order_status public.order_status not null default 'order_received',
  notify_overdue boolean not null default true,
  updated_at timestamptz not null default now()
);
insert into public.company_settings (id) values (1);

-- ---------------------------------------------------------------------------
-- Counters (order numbers, client codes) and invoice series
-- ---------------------------------------------------------------------------
create table public.doc_counters (
  key text primary key,
  last_value integer not null default 0
);

create or replace function public.next_counter(counter_key text) returns integer
language plpgsql security definer set search_path = public as $$
declare v integer;
begin
  if not public.is_active_member() then raise exception 'Not allowed'; end if;
  insert into public.doc_counters (key, last_value) values (counter_key, 1)
  on conflict (key) do update set last_value = public.doc_counters.last_value + 1
  returning last_value into v;
  return v;
end;
$$;

create or replace function public.fy_label(d date) returns text
language sql stable set search_path = public as $$
  with s as (select fy_start_month m from public.company_settings where id = 1),
  y as (select case when extract(month from d) >= s.m then extract(year from d)::int else extract(year from d)::int - 1 end as start, s.m from s)
  select case when y.m = 1 then y.start::text else y.start::text || '-' || lpad(((y.start + 1) % 100)::text, 2, '0') end from y;
$$;

-- One running number per (series, financial year). last_number is editable by the owner so numbering can
-- continue from existing paper/Excel invoices (e.g. M series 2026-27 continues after 18).
create table public.invoice_series (
  series text not null check (series ~ '^[A-Za-z0-9]{1,4}$'),
  fy text not null,
  last_number integer not null default 0 check (last_number >= 0),
  primary key (series, fy)
);

-- ---------------------------------------------------------------------------
-- Master data
-- ---------------------------------------------------------------------------
create table public.clients (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  company_name text not null check (length(trim(company_name)) > 0),
  contact_person text default '',
  email text default '',
  phone text default '',
  billing_address text default '',
  shipping_address text default '',
  city text default '',
  state text default '',
  state_code text default '' check (state_code = '' or state_code ~ '^[0-9]{2}$'),
  pincode text default '',
  country text not null default 'India',
  gstin text default '',
  payment_terms text default '',
  payment_terms_days integer,
  invoice_series text not null check (invoice_series ~ '^[A-Za-z0-9]{1,4}$'),
  notes text default '',
  archived_at timestamptz,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index clients_series_unique on public.clients (upper(invoice_series));

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  marketplace public.marketplace not null default 'other',
  country text default '',
  website text default '',
  contact_name text default '',
  email text default '',
  phone text default '',
  notes text default '',
  archived_at timestamptz,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index suppliers_name_unique on public.suppliers (lower(name), marketplace);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  url text default '',
  image_url text default '',
  description text default '',
  hsn_code text default '',
  uom text not null default 'Nos',
  unit_weight_kg numeric(10,3) check (unit_weight_kg is null or unit_weight_kg > 0),
  notes text default '',
  archived_at timestamptz,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index products_name_idx on public.products (lower(name));

-- ---------------------------------------------------------------------------
-- Orders
-- ---------------------------------------------------------------------------
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_no text unique not null,
  client_id uuid not null references public.clients(id),
  order_date date not null default current_date,
  expected_delivery_date date,
  status public.order_status not null default 'order_received',
  status_overridden boolean not null default false,
  quotation_confirmed boolean not null default false,
  notes text default '',
  completed_at timestamptz,
  cancelled_at timestamptz,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index orders_client_idx on public.orders (client_id);
create index orders_date_idx on public.orders (order_date);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id),
  product_id uuid references public.products(id),
  line_no integer not null,
  product_name text not null check (length(trim(product_name)) > 0),
  product_url text default '',
  image_url text default '',
  description text default '',
  marketplace public.marketplace,
  hsn_code text default '',
  uom text not null default 'Nos',
  quantity numeric(12,3) not null check (quantity > 0),
  unit_price_inr numeric(14,2) not null check (unit_price_inr >= 0), -- GST-exclusive quote
  unit_weight_kg numeric(10,3) check (unit_weight_kg is null or unit_weight_kg > 0),
  expected_delivery_date date,
  delivered_qty numeric(12,3) not null default 0 check (delivered_qty >= 0),
  notes text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (order_id, line_no)
);
create index order_items_order_idx on public.order_items (order_id);
create index order_items_product_idx on public.order_items (product_id);

-- ---------------------------------------------------------------------------
-- Procurement: many purchase entries per order item, each with its own rate snapshot
-- ---------------------------------------------------------------------------
create table public.purchases (
  id uuid primary key default gen_random_uuid(),
  order_item_id uuid not null references public.order_items(id),
  supplier_id uuid references public.suppliers(id),
  supplier_name text not null default '',
  marketplace public.marketplace not null default 'other',
  purchase_url text default '',
  purchase_date date not null default current_date,
  quantity numeric(12,3) not null check (quantity > 0),
  unit_price numeric(14,4) not null check (unit_price >= 0),
  currency public.currency_code not null default 'INR',
  exchange_rate numeric(14,6) not null default 1 check (exchange_rate > 0),
  rate_source text not null default 'manual',
  rate_date date,
  amount_original numeric(16,4) generated always as (round(quantity * unit_price, 4)) stored,
  amount_inr_computed numeric(14,2) generated always as (round(quantity * unit_price * exchange_rate, 2)) stored,
  amount_inr_actual numeric(14,2) check (amount_inr_actual is null or amount_inr_actual >= 0),
  expected_delivery_date date,
  received_date date,
  status public.purchase_status not null default 'ordered',
  notes text default '',
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint inr_rate_is_one check (currency <> 'INR' or exchange_rate = 1)
);
create index purchases_item_idx on public.purchases (order_item_id);
create index purchases_date_idx on public.purchases (purchase_date);
create index purchases_supplier_idx on public.purchases (supplier_id);

-- ---------------------------------------------------------------------------
-- Logistics: one combined (shipping + customs) expense per shipment, split by weight
-- ---------------------------------------------------------------------------
create table public.shipments (
  id uuid primary key default gen_random_uuid(),
  shipment_no text unique not null,
  provider text not null default '',
  total_cost_inr numeric(14,2) not null default 0 check (total_cost_inr >= 0),
  tracking_no text default '',
  shipment_date date,
  expected_arrival_date date,
  actual_arrival_date date,
  status public.shipment_status not null default 'draft',
  finalised_at timestamptz,
  notes text default '',
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.shipment_items (
  shipment_id uuid not null references public.shipments(id),
  order_item_id uuid not null references public.order_items(id),
  quantity numeric(12,3) not null check (quantity > 0),
  unit_weight_kg numeric(10,3) check (unit_weight_kg is null or unit_weight_kg > 0), -- snapshot, editable until finalised
  allocated_cost_inr numeric(14,2), -- written when the shipment cost is finalised
  primary key (shipment_id, order_item_id)
);
create index shipment_items_item_idx on public.shipment_items (order_item_id);

-- Business overheads not tied to a product (reduce NET profit only)
create table public.overheads (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders(id),
  expense_date date not null default current_date,
  category text not null default 'general',
  description text not null default '',
  amount_inr numeric(14,2) not null check (amount_inr >= 0),
  cancelled boolean not null default false,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Invoices
-- ---------------------------------------------------------------------------
create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  invoice_no text unique, -- null while draft; assigned on issue
  series text not null,
  fy text,
  seq integer,
  order_id uuid not null references public.orders(id),
  client_id uuid not null references public.clients(id),
  invoice_date date not null default current_date,
  date_of_supply date,
  due_date date,
  place_of_supply text default '',
  place_of_supply_state_code text default '',
  tax_type public.tax_type not null default 'inter_state',
  reverse_charge boolean not null default false,
  transport_mode text default '',
  vehicle_no text default '',
  freight_inr numeric(14,2) not null default 0 check (freight_inr >= 0),
  freight_taxable boolean not null default true,
  -- Snapshots so a later change to client/company details never alters an issued invoice
  seller_snapshot jsonb not null default '{}'::jsonb,
  buyer_snapshot jsonb not null default '{}'::jsonb,
  consignee_snapshot jsonb not null default '{}'::jsonb,
  amount numeric(14,2) not null default 0,
  discount numeric(14,2) not null default 0,
  taxable_amount numeric(14,2) not null default 0,
  cgst numeric(14,2) not null default 0,
  sgst numeric(14,2) not null default 0,
  igst numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0,
  payment_terms text default '',
  terms text default '',
  notes text default '',
  status public.invoice_status not null default 'draft',
  issued_at timestamptz,
  sent_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (series, fy, seq),
  constraint issued_has_number check (status = 'draft' or invoice_no is not null)
);
create index invoices_order_idx on public.invoices (order_id);
create index invoices_client_idx on public.invoices (client_id);
create index invoices_date_idx on public.invoices (invoice_date);

create table public.invoice_lines (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id),
  order_item_id uuid references public.order_items(id),
  line_no integer not null,
  description text not null,
  hsn_code text default '',
  uom text default 'Nos',
  quantity numeric(12,3) not null check (quantity > 0),
  rate numeric(14,2) not null check (rate >= 0),
  amount numeric(14,2) not null,
  discount numeric(14,2) not null default 0,
  taxable_amount numeric(14,2) not null,
  gst_rate numeric(5,2) not null default 18,
  cgst numeric(14,2) not null default 0,
  sgst numeric(14,2) not null default 0,
  igst numeric(14,2) not null default 0,
  total numeric(14,2) not null,
  unique (invoice_id, line_no)
);

-- Issue a draft invoice: assigns the next number for its series + FY under a row lock (no duplicates, no gaps
-- from abandoned drafts).
create or replace function public.issue_invoice(p_invoice_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  inv public.invoices;
  v_fy text;
  v_seq integer;
  v_no text;
  s public.company_settings;
begin
  if not public.has_permission('finance') then
    raise exception 'Not allowed to issue invoices';
  end if;
  select * into inv from public.invoices where id = p_invoice_id for update;
  if not found then raise exception 'Invoice not found'; end if;
  if inv.status <> 'draft' then raise exception 'Invoice % is already %', coalesce(inv.invoice_no, inv.id::text), inv.status; end if;
  if not exists (select 1 from public.invoice_lines where invoice_id = inv.id) then
    raise exception 'Invoice has no lines';
  end if;
  select * into s from public.company_settings where id = 1;
  v_fy := public.fy_label(inv.invoice_date);

  insert into public.invoice_series (series, fy, last_number) values (inv.series, v_fy, 0)
  on conflict do nothing;
  update public.invoice_series set last_number = last_number + 1
  where series = inv.series and fy = v_fy
  returning last_number into v_seq;

  v_no := replace(replace(replace(s.invoice_number_pattern, '{FY}', v_fy), '{SERIES}', inv.series),
          '{SEQ}', case when s.invoice_seq_padding > 0 then lpad(v_seq::text, s.invoice_seq_padding, '0') else v_seq::text end);
  if length(v_no) > 16 then raise exception 'Invoice number % is longer than 16 characters', v_no; end if;

  update public.invoices
     set invoice_no = v_no, fy = v_fy, seq = v_seq, status = 'issued', issued_at = now()
   where id = inv.id;
  return v_no;
end;
$$;

-- ---------------------------------------------------------------------------
-- Payments (append-only; corrections are reversal/adjustment rows)
-- ---------------------------------------------------------------------------
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id),
  payment_date date not null default current_date,
  amount numeric(14,2) not null check (amount <> 0),
  kind public.payment_kind not null default 'payment',
  reverses_payment_id uuid references public.payments(id),
  method text default '',
  reference text default '',
  notes text default '',
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  constraint payment_sign check (
    (kind = 'payment' and amount > 0) or (kind = 'reversal' and amount < 0) or kind = 'adjustment'
  )
);
create index payments_invoice_idx on public.payments (invoice_id);
create index payments_date_idx on public.payments (payment_date);

-- ---------------------------------------------------------------------------
-- Audit log
-- ---------------------------------------------------------------------------
create table public.audit_log (
  id bigint generated always as identity primary key,
  table_name text not null,
  record_id text,
  action text not null,
  old_data jsonb,
  new_data jsonb,
  changed_by uuid,
  changed_at timestamptz not null default now()
);
create index audit_log_record_idx on public.audit_log (table_name, record_id);
create index audit_log_time_idx on public.audit_log (changed_at desc);

create or replace function public.audit_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  rid text;
begin
  if tg_op = 'DELETE' then
    rid := coalesce(to_jsonb(old) ->> 'id', to_jsonb(old) ->> 'key');
    insert into public.audit_log (table_name, record_id, action, old_data, changed_by)
    values (tg_table_name, rid, tg_op, to_jsonb(old), auth.uid());
    return old;
  end if;
  rid := coalesce(to_jsonb(new) ->> 'id', to_jsonb(new) ->> 'key',
                  (to_jsonb(new) ->> 'shipment_id') || ':' || (to_jsonb(new) ->> 'order_item_id'),
                  (to_jsonb(new) ->> 'series') || ':' || (to_jsonb(new) ->> 'fy'));
  if tg_op = 'UPDATE' then
    if to_jsonb(old) - 'updated_at' = to_jsonb(new) - 'updated_at' then return new; end if;
    insert into public.audit_log (table_name, record_id, action, old_data, new_data, changed_by)
    values (tg_table_name, rid, tg_op, to_jsonb(old), to_jsonb(new), auth.uid());
  else
    insert into public.audit_log (table_name, record_id, action, new_data, changed_by)
    values (tg_table_name, rid, tg_op, to_jsonb(new), auth.uid());
  end if;
  return new;
end;
$$;

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.block_delete() returns trigger
language plpgsql as $$
begin
  raise exception '% records cannot be deleted. Cancel, archive or reverse them instead.', tg_table_name;
end;
$$;

-- Issued invoices are frozen: only status changes (sent / cancelled), sent date and notes may change.
create or replace function public.protect_issued_invoice() returns trigger
language plpgsql as $$
begin
  if old.status = 'draft' then return new; end if;
  if old.status = 'cancelled' then raise exception 'Cancelled invoices cannot be changed'; end if;
  if (to_jsonb(new) - array['status','sent_at','cancelled_at','cancel_reason','notes','updated_at'])
     is distinct from (to_jsonb(old) - array['status','sent_at','cancelled_at','cancel_reason','notes','updated_at']) then
    raise exception 'Invoice % is issued; its amounts and details are locked. Cancel it and issue a new one.', old.invoice_no;
  end if;
  if new.status = 'draft' then raise exception 'An issued invoice cannot go back to draft'; end if;
  return new;
end;
$$;

create or replace function public.protect_invoice_lines() returns trigger
language plpgsql as $$
declare st public.invoice_status;
begin
  select status into st from public.invoices where id = coalesce(new.invoice_id, old.invoice_id);
  if st <> 'draft' then raise exception 'Lines of an issued invoice cannot be changed'; end if;
  return coalesce(new, old);
end;
$$;

create or replace function public.protect_payments() returns trigger
language plpgsql as $$
begin
  raise exception 'Payments cannot be edited. Record a reversal or adjustment instead.';
end;
$$;

create trigger invoices_protect before update on public.invoices for each row execute function public.protect_issued_invoice();
create trigger invoice_lines_protect before insert or update or delete on public.invoice_lines for each row execute function public.protect_invoice_lines();
create trigger payments_no_update before update on public.payments for each row execute function public.protect_payments();

do $$
declare t text;
begin
  foreach t in array array['profiles','company_settings','clients','suppliers','products','orders','order_items',
                           'purchases','shipments','overheads','invoices'] loop
    execute format('create trigger %I_touch before update on public.%I for each row execute function public.touch_updated_at()', t, t);
  end loop;
  foreach t in array array['profiles','company_settings','clients','suppliers','products','orders','order_items',
                           'purchases','shipments','shipment_items','overheads','invoices','invoice_lines','payments',
                           'invoice_series'] loop
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function public.audit_trigger()', t, t);
  end loop;
  foreach t in array array['clients','suppliers','orders','purchases','shipments','overheads',
                           'invoices','payments','audit_log','company_settings'] loop
    execute format('create trigger %I_no_delete before delete on public.%I for each row execute function public.block_delete()', t, t);
  end loop;
end $$;

-- A user may not change their own role/active flag (prevents an owner locking themselves out by accident,
-- and staff from promoting themselves even if a policy were misconfigured).
create or replace function public.protect_profile() returns trigger
language plpgsql as $$
begin
  if auth.uid() = old.id and (new.role is distinct from old.role or new.active is distinct from old.active
                              or new.permissions is distinct from old.permissions) then
    raise exception 'You cannot change your own role, permissions or active status';
  end if;
  return new;
end;
$$;
create trigger profiles_protect before update on public.profiles for each row execute function public.protect_profile();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.company_settings enable row level security;
alter table public.doc_counters enable row level security;
alter table public.invoice_series enable row level security;
alter table public.clients enable row level security;
alter table public.suppliers enable row level security;
alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.purchases enable row level security;
alter table public.shipments enable row level security;
alter table public.shipment_items enable row level security;
alter table public.overheads enable row level security;
alter table public.invoices enable row level security;
alter table public.invoice_lines enable row level security;
alter table public.payments enable row level security;
alter table public.audit_log enable row level security;

-- profiles
create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_owner());
create policy profiles_owner_update on public.profiles for update to authenticated
  using (public.is_owner()) with check (public.is_owner());
create policy profiles_self_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- settings: everyone signed in can read (invoice header), only the owner can change
create policy settings_read on public.company_settings for select to authenticated using (public.is_active_member());
create policy settings_update on public.company_settings for update to authenticated
  using (public.is_owner()) with check (public.is_owner());

-- counters are only touched through security-definer functions
create policy counters_read on public.doc_counters for select to authenticated using (public.is_active_member());

create policy series_read on public.invoice_series for select to authenticated using (public.is_active_member());
create policy series_write on public.invoice_series for all to authenticated
  using (public.is_owner()) with check (public.is_owner());

-- operational tables: any active member can read/insert/update (no delete policies: delete is never allowed)
do $$
declare t text;
begin
  foreach t in array array['clients','suppliers','products','orders','order_items','purchases','shipments','shipment_items'] loop
    execute format('create policy %I_read on public.%I for select to authenticated using (public.is_active_member())', t, t);
    execute format('create policy %I_insert on public.%I for insert to authenticated with check (public.is_active_member())', t, t);
    execute format('create policy %I_update on public.%I for update to authenticated using (public.is_active_member()) with check (public.is_active_member())', t, t);
  end loop;
  -- finance tables: read for members, write only with the "finance" permission (owner always has it)
  foreach t in array array['overheads','invoices','invoice_lines','payments'] loop
    execute format('create policy %I_read on public.%I for select to authenticated using (public.is_active_member())', t, t);
    execute format('create policy %I_insert on public.%I for insert to authenticated with check (public.has_permission(''finance''))', t, t);
    execute format('create policy %I_update on public.%I for update to authenticated using (public.has_permission(''finance'')) with check (public.has_permission(''finance''))', t, t);
  end loop;
end $$;

-- shipment_items rows may be removed while a shipment is still a draft (re-planning what goes in the box)
create policy shipment_items_delete on public.shipment_items for delete to authenticated
  using (public.is_active_member() and exists (select 1 from public.shipments s where s.id = shipment_id and s.status <> 'finalised'));
-- an order line can be removed only while nothing references it (foreign keys block it otherwise)
create policy order_items_delete on public.order_items for delete to authenticated using (public.is_active_member());
-- invoice lines may be removed while the invoice is a draft (trigger enforces draft-only)
create policy invoice_lines_delete on public.invoice_lines for delete to authenticated using (public.has_permission('finance'));

create policy audit_read on public.audit_log for select to authenticated using (public.is_owner());

-- RPC access
revoke all on function public.next_counter(text) from public;
grant execute on function public.next_counter(text) to authenticated;
revoke all on function public.issue_invoice(uuid) from public;
grant execute on function public.issue_invoice(uuid) to authenticated;
