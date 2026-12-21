-- Milestone 4: invoicing and payments.

-- 1. Numbering. Heartways' invoices keep one running number per series across financial years
--    (2025-26/M/02 was followed by 2026-27/M/03), so that is the default. Restarting at 1 each April is optional.
alter table public.company_settings add column if not exists invoice_number_reset_yearly boolean not null default false;

-- Continuous numbering keeps its counter under fy = 'ALL'. Carry over any per-year counters as the running number.
insert into public.invoice_series (series, fy, last_number)
select series, 'ALL', max(last_number) from public.invoice_series where fy <> 'ALL' group by series
on conflict (series, fy) do update set last_number = greatest(public.invoice_series.last_number, excluded.last_number);

-- 2. Proforma invoices share the client's number series (as Heartways' 2025-26/M/01 did) but are not tax invoices:
--    they never count as sales or receivables.
do $$ begin
  create type public.invoice_kind as enum ('tax_invoice', 'proforma');
exception when duplicate_object then null; end $$;
alter table public.invoices add column if not exists kind public.invoice_kind not null default 'tax_invoice';

-- 3. "Advance Received" printed on a tax invoice and deducted from what's payable (e.g. an advance paid against a proforma).
alter table public.invoices add column if not exists advance_inr numeric(14,2) not null default 0 check (advance_inr >= 0);

-- 4. Invoices brought in from earlier paper/Excel records.
alter table public.invoices add column if not exists imported boolean not null default false;
alter table public.invoices add column if not exists source_file text;

-- 5. Orders whose purchase/shipping costs haven't been entered (e.g. imported history): left out of profit figures.
alter table public.orders add column if not exists costs_not_entered boolean not null default false;

-- Issue: next running number for the series (or for series + financial year if yearly restart is switched on).
create or replace function public.issue_invoice(p_invoice_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  inv public.invoices;
  v_fy text;
  v_key text;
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
  v_key := case when s.invoice_number_reset_yearly then v_fy else 'ALL' end;

  insert into public.invoice_series (series, fy, last_number) values (inv.series, v_key, 0)
  on conflict do nothing;
  update public.invoice_series set last_number = last_number + 1
  where series = inv.series and fy = v_key
  returning last_number into v_seq;

  v_no := replace(replace(replace(s.invoice_number_pattern, '{FY}', v_fy), '{SERIES}', inv.series),
          '{SEQ}', case when s.invoice_seq_padding > 0 then lpad(v_seq::text, s.invoice_seq_padding, '0') else v_seq::text end);
  if length(v_no) > 16 then raise exception 'Invoice number % is longer than 16 characters', v_no; end if;
  if exists (select 1 from public.invoices where invoice_no = v_no) then
    raise exception 'Invoice number % already exists. Check the series counter in Settings.', v_no;
  end if;

  update public.invoices
     set invoice_no = v_no, fy = v_fy, seq = v_seq, status = 'issued', issued_at = now()
   where id = inv.id;
  return v_no;
end;
$$;
revoke execute on function public.issue_invoice(uuid) from public, anon;
grant execute on function public.issue_invoice(uuid) to authenticated;

-- Save a draft invoice (header + lines) in one transaction. Totals are computed by the app's tested GST engine;
-- the database refuses a draft whose lines don't add up to its header.
create or replace function public.save_invoice_draft(p_invoice_id uuid, p jsonb) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_id uuid := p_invoice_id;
  v_line jsonb;
  v_n integer := 0;
  t record;
begin
  if not public.has_permission('finance') then raise exception 'Not allowed to edit invoices'; end if;
  if jsonb_typeof(p -> 'lines') <> 'array' or jsonb_array_length(p -> 'lines') = 0 then
    raise exception 'An invoice needs at least one line';
  end if;
  if v_id is null then
    insert into public.invoices (series, order_id, client_id, kind) values (
      p ->> 'series', (p ->> 'order_id')::uuid, (p ->> 'client_id')::uuid, coalesce(nullif(p ->> 'kind', ''), 'tax_invoice')::public.invoice_kind)
    returning id into v_id;
  else
    perform 1 from public.invoices where id = v_id and status = 'draft' for update;
    if not found then raise exception 'Only draft invoices can be edited'; end if;
    delete from public.invoice_lines where invoice_id = v_id;
  end if;

  update public.invoices set
    kind = coalesce(nullif(p ->> 'kind', ''), 'tax_invoice')::public.invoice_kind,
    invoice_date = (p ->> 'invoice_date')::date,
    date_of_supply = nullif(p ->> 'date_of_supply', '')::date,
    due_date = nullif(p ->> 'due_date', '')::date,
    place_of_supply = coalesce(p ->> 'place_of_supply', ''),
    place_of_supply_state_code = coalesce(p ->> 'place_of_supply_state_code', ''),
    tax_type = (p ->> 'tax_type')::public.tax_type,
    reverse_charge = coalesce((p ->> 'reverse_charge')::boolean, false),
    transport_mode = coalesce(p ->> 'transport_mode', ''),
    vehicle_no = coalesce(p ->> 'vehicle_no', ''),
    freight_inr = coalesce((p ->> 'freight_inr')::numeric, 0),
    freight_taxable = coalesce((p ->> 'freight_taxable')::boolean, true),
    advance_inr = coalesce((p ->> 'advance_inr')::numeric, 0),
    seller_snapshot = coalesce(p -> 'seller_snapshot', '{}'::jsonb),
    buyer_snapshot = coalesce(p -> 'buyer_snapshot', '{}'::jsonb),
    consignee_snapshot = coalesce(p -> 'consignee_snapshot', '{}'::jsonb),
    amount = (p ->> 'amount')::numeric,
    discount = (p ->> 'discount')::numeric,
    taxable_amount = (p ->> 'taxable_amount')::numeric,
    cgst = (p ->> 'cgst')::numeric,
    sgst = (p ->> 'sgst')::numeric,
    igst = (p ->> 'igst')::numeric,
    total = (p ->> 'total')::numeric,
    payment_terms = coalesce(p ->> 'payment_terms', ''),
    terms = coalesce(p ->> 'terms', ''),
    notes = coalesce(p ->> 'notes', '')
  where id = v_id;

  for v_line in select * from jsonb_array_elements(p -> 'lines') loop
    v_n := v_n + 1;
    insert into public.invoice_lines (invoice_id, order_item_id, line_no, description, hsn_code, uom, quantity, rate,
      amount, discount, taxable_amount, gst_rate, cgst, sgst, igst, total)
    values (v_id, nullif(v_line ->> 'order_item_id', '')::uuid, v_n, v_line ->> 'description', coalesce(v_line ->> 'hsn_code', ''),
      coalesce(nullif(v_line ->> 'uom', ''), 'Nos'), (v_line ->> 'quantity')::numeric, (v_line ->> 'rate')::numeric,
      (v_line ->> 'amount')::numeric, coalesce((v_line ->> 'discount')::numeric, 0), (v_line ->> 'taxable_amount')::numeric,
      (v_line ->> 'gst_rate')::numeric, (v_line ->> 'cgst')::numeric, (v_line ->> 'sgst')::numeric,
      (v_line ->> 'igst')::numeric, (v_line ->> 'total')::numeric);
  end loop;

  -- Reconciliation: lines must add up to the header (freight is header-only).
  select coalesce(sum(taxable_amount), 0) tx, coalesce(sum(cgst), 0) c, coalesce(sum(sgst), 0) s, coalesce(sum(igst), 0) i,
         coalesce(sum(total), 0) tot
    into t from public.invoice_lines where invoice_id = v_id;
  perform 1 from public.invoices inv where inv.id = v_id
     and inv.taxable_amount = t.tx
     and inv.cgst >= t.c and inv.sgst >= t.s and inv.igst >= t.i
     and inv.total = t.tot + inv.freight_inr + (inv.cgst - t.c) + (inv.sgst - t.s) + (inv.igst - t.i)
     and inv.total >= inv.advance_inr;
  if not found then raise exception 'Invoice totals do not add up to its lines'; end if;
  return v_id;
end;
$$;
revoke execute on function public.save_invoice_draft(uuid, jsonb) from public, anon;
grant execute on function public.save_invoice_draft(uuid, jsonb) to authenticated;

-- Payments only against issued/sent invoices; cancelling an invoice needs its payments reversed first.
create or replace function public.check_payment_invoice() returns trigger
language plpgsql set search_path = public as $$
declare st public.invoice_status;
begin
  select status into st from public.invoices where id = new.invoice_id;
  if st not in ('issued', 'sent') then raise exception 'Payments can only be recorded against an issued invoice'; end if;
  return new;
end;
$$;
drop trigger if exists payments_check_invoice on public.payments;
create trigger payments_check_invoice before insert on public.payments for each row execute function public.check_payment_invoice();
revoke execute on function public.check_payment_invoice() from public, anon, authenticated;

create or replace function public.protect_issued_invoice() returns trigger
language plpgsql set search_path = public as $$
begin
  if old.status = 'draft' then return new; end if;
  if old.status = 'cancelled' then raise exception 'Cancelled invoices cannot be changed'; end if;
  if (to_jsonb(new) - array['status','sent_at','cancelled_at','cancel_reason','notes','updated_at'])
     is distinct from (to_jsonb(old) - array['status','sent_at','cancelled_at','cancel_reason','notes','updated_at']) then
    raise exception 'Invoice % is issued; its amounts and details are locked. Cancel it and issue a new one.', old.invoice_no;
  end if;
  if new.status = 'draft' then raise exception 'An issued invoice cannot go back to draft'; end if;
  if new.status = 'cancelled' and coalesce((select sum(amount) from public.payments where invoice_id = old.id), 0) <> 0 then
    raise exception 'Invoice % has payments recorded. Reverse them before cancelling.', old.invoice_no;
  end if;
  return new;
end;
$$;

create index if not exists invoices_kind_idx on public.invoices (kind);
