-- Atomic order save: header + all product lines in one transaction.
-- SECURITY INVOKER: every insert/update still goes through Row Level Security as the calling user.
--
-- Payload:
-- {
--   "client_id": uuid, "order_date": "YYYY-MM-DD", "expected_delivery_date": "YYYY-MM-DD"|null,
--   "notes": text, "quotation_confirmed": bool,
--   "items": [{ "id": uuid|null, "product_id": uuid|null, "product_name": text, "product_url": text,
--               "image_url": text, "description": text, "marketplace": text|null, "hsn_code": text,
--               "uom": text, "quantity": number, "unit_price_inr": number, "unit_weight_kg": number|null,
--               "expected_delivery_date": date|null, "notes": text }]
-- }

create or replace function public.save_order(p_order_id uuid, p jsonb) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_order_id uuid := p_order_id;
  v_fy text;
  v_n integer;
  v_item jsonb;
  v_line integer := 0;
  v_keep uuid[] := '{}';
  v_item_id uuid;
  v_product_id uuid;
  v_status public.order_status;
begin
  if not public.is_active_member() then raise exception 'Not allowed'; end if;
  if jsonb_typeof(p -> 'items') <> 'array' or jsonb_array_length(p -> 'items') = 0 then
    raise exception 'An order needs at least one product';
  end if;

  if v_order_id is null then
    v_fy := public.fy_label(coalesce((p ->> 'order_date')::date, current_date));
    v_n := public.next_counter('order:' || v_fy);
    select default_order_status into v_status from public.company_settings where id = 1;
    insert into public.orders (order_no, client_id, order_date, expected_delivery_date, notes, quotation_confirmed, status)
    values (
      'ORD-' || v_fy || '-' || lpad(v_n::text, 3, '0'),
      (p ->> 'client_id')::uuid,
      coalesce((p ->> 'order_date')::date, current_date),
      nullif(p ->> 'expected_delivery_date', '')::date,
      coalesce(p ->> 'notes', ''),
      coalesce((p ->> 'quotation_confirmed')::boolean, false),
      coalesce(v_status, 'order_received')
    )
    returning id into v_order_id;
  else
    update public.orders set
      client_id = (p ->> 'client_id')::uuid,
      order_date = coalesce((p ->> 'order_date')::date, order_date),
      expected_delivery_date = nullif(p ->> 'expected_delivery_date', '')::date,
      notes = coalesce(p ->> 'notes', ''),
      quotation_confirmed = coalesce((p ->> 'quotation_confirmed')::boolean, quotation_confirmed)
    where id = v_order_id;
    if not found then raise exception 'Order not found'; end if;
    -- Free line numbers so re-ordered lines don't collide with the unique (order_id, line_no) index
    update public.order_items set line_no = -line_no - 1000 where order_id = v_order_id;
  end if;

  for v_item in select * from jsonb_array_elements(p -> 'items') loop
    v_line := v_line + 1;
    v_product_id := nullif(v_item ->> 'product_id', '')::uuid;

    -- Link to the reusable product catalogue: reuse a product with the same name (and URL if given), else create it.
    if v_product_id is null then
      select id into v_product_id from public.products
       where lower(name) = lower(trim(v_item ->> 'product_name'))
         and (coalesce(v_item ->> 'product_url', '') = '' or url = v_item ->> 'product_url')
       order by created_at limit 1;
      if v_product_id is null then
        insert into public.products (name, url, image_url, description, hsn_code, uom, unit_weight_kg)
        values (
          trim(v_item ->> 'product_name'),
          coalesce(v_item ->> 'product_url', ''),
          coalesce(v_item ->> 'image_url', ''),
          coalesce(v_item ->> 'description', ''),
          coalesce(v_item ->> 'hsn_code', ''),
          coalesce(nullif(v_item ->> 'uom', ''), 'Nos'),
          nullif(v_item ->> 'unit_weight_kg', '')::numeric
        )
        returning id into v_product_id;
      end if;
    end if;

    v_item_id := nullif(v_item ->> 'id', '')::uuid;
    if v_item_id is not null then
      update public.order_items set
        product_id = v_product_id,
        line_no = v_line,
        product_name = trim(v_item ->> 'product_name'),
        product_url = coalesce(v_item ->> 'product_url', ''),
        image_url = coalesce(v_item ->> 'image_url', ''),
        description = coalesce(v_item ->> 'description', ''),
        marketplace = nullif(v_item ->> 'marketplace', '')::public.marketplace,
        hsn_code = coalesce(v_item ->> 'hsn_code', ''),
        uom = coalesce(nullif(v_item ->> 'uom', ''), 'Nos'),
        quantity = (v_item ->> 'quantity')::numeric,
        unit_price_inr = (v_item ->> 'unit_price_inr')::numeric,
        unit_weight_kg = nullif(v_item ->> 'unit_weight_kg', '')::numeric,
        expected_delivery_date = nullif(v_item ->> 'expected_delivery_date', '')::date,
        notes = coalesce(v_item ->> 'notes', '')
      where id = v_item_id and order_id = v_order_id;
      if not found then raise exception 'Order line % does not belong to this order', v_item_id; end if;
    else
      insert into public.order_items (order_id, product_id, line_no, product_name, product_url, image_url, description,
        marketplace, hsn_code, uom, quantity, unit_price_inr, unit_weight_kg, expected_delivery_date, notes)
      values (
        v_order_id, v_product_id, v_line, trim(v_item ->> 'product_name'),
        coalesce(v_item ->> 'product_url', ''), coalesce(v_item ->> 'image_url', ''), coalesce(v_item ->> 'description', ''),
        nullif(v_item ->> 'marketplace', '')::public.marketplace, coalesce(v_item ->> 'hsn_code', ''),
        coalesce(nullif(v_item ->> 'uom', ''), 'Nos'),
        (v_item ->> 'quantity')::numeric, (v_item ->> 'unit_price_inr')::numeric,
        nullif(v_item ->> 'unit_weight_kg', '')::numeric,
        nullif(v_item ->> 'expected_delivery_date', '')::date, coalesce(v_item ->> 'notes', '')
      )
      returning id into v_item_id;
    end if;
    v_keep := v_keep || v_item_id;
  end loop;

  -- Lines removed in the form. Fails (and rolls everything back) if a removed line already has purchases,
  -- shipments or invoice lines.
  delete from public.order_items where order_id = v_order_id and not (id = any (v_keep));

  return v_order_id;
end;
$$;

revoke all on function public.save_order(uuid, jsonb) from public;
grant execute on function public.save_order(uuid, jsonb) to authenticated;

-- Client codes (CL-001, CL-002 …) are assigned inside the insert's own transaction, so a rejected insert
-- (e.g. duplicate invoice series) doesn't burn a number.
create or replace function public.assign_client_code() returns trigger
language plpgsql as $$
begin
  if new.code is null or new.code = '' then
    new.code := 'CL-' || lpad(public.next_counter('client')::text, 3, '0');
  end if;
  return new;
end;
$$;
alter table public.clients alter column code drop not null;
create trigger clients_assign_code before insert on public.clients for each row execute function public.assign_client_code();
alter table public.clients add constraint clients_code_present check (code is not null) not valid;
