-- Milestone 2: shipments (one combined shipping + customs cost, split across products by weight).
-- The split itself is computed by the app's tested finance engine; the database refuses any split that doesn't
-- add up exactly to the shipment cost, and saves everything in one transaction.

-- SHP-2026-27-001 … assigned inside the insert's transaction.
create or replace function public.assign_shipment_no() returns trigger
language plpgsql set search_path = public as $$
declare v_fy text;
begin
  if new.shipment_no is null or new.shipment_no = '' then
    v_fy := public.fy_label(coalesce(new.shipment_date, current_date));
    new.shipment_no := 'SHP-' || v_fy || '-' || lpad(public.next_counter('shipment:' || v_fy)::text, 3, '0');
  end if;
  return new;
end;
$$;
alter table public.shipments alter column shipment_no drop not null;
create trigger shipments_assign_no before insert on public.shipments for each row execute function public.assign_shipment_no();
revoke execute on function public.assign_shipment_no() from public, anon, authenticated;

-- Save a shipment header and its contents atomically. Only while not finalised.
-- p: { provider, total_cost_inr, tracking_no, shipment_date, expected_arrival_date, actual_arrival_date, status, notes,
--      items: [{ order_item_id, quantity, unit_weight_kg }] }
create or replace function public.save_shipment(p_shipment_id uuid, p jsonb) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_id uuid := p_shipment_id;
  v_status public.shipment_status;
  v_item jsonb;
begin
  if not public.is_active_member() then raise exception 'Not allowed'; end if;
  if jsonb_typeof(p -> 'items') <> 'array' or jsonb_array_length(p -> 'items') = 0 then
    raise exception 'A shipment needs at least one product';
  end if;
  v_status := coalesce(nullif(p ->> 'status', ''), 'draft')::public.shipment_status;
  if v_status = 'finalised' then raise exception 'Use "Finalise cost" to finalise a shipment'; end if;

  if v_id is null then
    insert into public.shipments (provider, total_cost_inr, tracking_no, shipment_date, expected_arrival_date,
                                  actual_arrival_date, status, notes)
    values (coalesce(p ->> 'provider', ''), coalesce((p ->> 'total_cost_inr')::numeric, 0), coalesce(p ->> 'tracking_no', ''),
            nullif(p ->> 'shipment_date', '')::date, nullif(p ->> 'expected_arrival_date', '')::date,
            nullif(p ->> 'actual_arrival_date', '')::date, v_status, coalesce(p ->> 'notes', ''))
    returning id into v_id;
  else
    perform 1 from public.shipments where id = v_id and status <> 'finalised' for update;
    if not found then raise exception 'Shipment not found or already finalised. Reopen it first.'; end if;
    update public.shipments set
      provider = coalesce(p ->> 'provider', ''),
      total_cost_inr = coalesce((p ->> 'total_cost_inr')::numeric, 0),
      tracking_no = coalesce(p ->> 'tracking_no', ''),
      shipment_date = nullif(p ->> 'shipment_date', '')::date,
      expected_arrival_date = nullif(p ->> 'expected_arrival_date', '')::date,
      actual_arrival_date = nullif(p ->> 'actual_arrival_date', '')::date,
      status = v_status,
      notes = coalesce(p ->> 'notes', '')
    where id = v_id;
    delete from public.shipment_items where shipment_id = v_id;
  end if;

  for v_item in select * from jsonb_array_elements(p -> 'items') loop
    insert into public.shipment_items (shipment_id, order_item_id, quantity, unit_weight_kg)
    values (v_id, (v_item ->> 'order_item_id')::uuid, (v_item ->> 'quantity')::numeric,
            nullif(v_item ->> 'unit_weight_kg', '')::numeric);
  end loop;
  return v_id;
end;
$$;

-- Lock in the cost split. p_allocs: [{ order_item_id, allocated_cost_inr }] computed by the app's finance engine.
create or replace function public.finalise_shipment(p_shipment_id uuid, p_allocs jsonb) returns void
language plpgsql security invoker set search_path = public as $$
declare
  s public.shipments;
  v_sum numeric;
  v_lines integer;
  v_given integer;
begin
  if not public.is_active_member() then raise exception 'Not allowed'; end if;
  select * into s from public.shipments where id = p_shipment_id for update;
  if not found then raise exception 'Shipment not found'; end if;
  if s.status = 'finalised' then raise exception 'Shipment % is already finalised', s.shipment_no; end if;
  if exists (select 1 from public.shipment_items where shipment_id = s.id and unit_weight_kg is null) then
    raise exception 'Every product in the shipment needs a weight before the cost can be finalised';
  end if;
  select count(*) into v_lines from public.shipment_items where shipment_id = s.id;
  select count(distinct (a ->> 'order_item_id')), coalesce(sum((a ->> 'allocated_cost_inr')::numeric), 0)
    into v_given, v_sum from jsonb_array_elements(p_allocs) a;
  if v_lines = 0 or v_given <> v_lines then raise exception 'The split must cover every product in the shipment'; end if;
  if v_sum <> s.total_cost_inr then
    raise exception 'The split (%) does not add up to the shipment cost (%)', v_sum, s.total_cost_inr;
  end if;
  update public.shipment_items si set allocated_cost_inr = (a ->> 'allocated_cost_inr')::numeric
    from jsonb_array_elements(p_allocs) a
   where si.shipment_id = s.id and si.order_item_id = (a ->> 'order_item_id')::uuid;
  update public.shipments set status = 'finalised', finalised_at = now(),
         actual_arrival_date = coalesce(actual_arrival_date, current_date)
   where id = s.id;
end;
$$;

-- Owner-only: unlock a finalised shipment to correct it (recorded in the audit log).
create or replace function public.reopen_shipment(p_shipment_id uuid) returns void
language plpgsql security invoker set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'Only the owner can reopen a finalised shipment'; end if;
  update public.shipments set status = 'arrived', finalised_at = null where id = p_shipment_id and status = 'finalised';
  if not found then raise exception 'Shipment is not finalised'; end if;
  update public.shipment_items set allocated_cost_inr = null where shipment_id = p_shipment_id;
end;
$$;

-- Shipment lines of a finalised shipment can't be changed at all (reopen first). Lines of a draft may carry any
-- allocated_cost_inr: the app ignores it until the shipment is finalised.
create or replace function public.protect_shipment_items() returns trigger
language plpgsql set search_path = public as $$
declare st public.shipment_status;
begin
  select status into st from public.shipments where id = coalesce(new.shipment_id, old.shipment_id);
  if st = 'finalised' then raise exception 'This shipment is finalised. Reopen it to make changes.'; end if;
  return coalesce(new, old);
end;
$$;
create trigger shipment_items_protect before insert or update or delete on public.shipment_items
  for each row execute function public.protect_shipment_items();
revoke execute on function public.protect_shipment_items() from public, anon, authenticated;

revoke execute on function public.save_shipment(uuid, jsonb) from public, anon;
revoke execute on function public.finalise_shipment(uuid, jsonb) from public, anon;
revoke execute on function public.reopen_shipment(uuid) from public, anon;
grant execute on function public.save_shipment(uuid, jsonb) to authenticated;
grant execute on function public.finalise_shipment(uuid, jsonb) to authenticated;
grant execute on function public.reopen_shipment(uuid) to authenticated;

-- Quick lookups for "what still needs shipping"
create index if not exists shipments_status_idx on public.shipments (status);

-- When the shipment's contents were handed to the client (prevents counting the same delivery twice).
alter table public.shipments add column if not exists delivered_at timestamptz;
