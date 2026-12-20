-- Hardening after Supabase's security/performance advisors.

-- 1. Nobody calls trigger functions or internal helpers over the API. Supabase grants EXECUTE on new functions to
--    anon/authenticated by default; take it back. Helpers used inside RLS policies keep EXECUTE for signed-in
--    users (policies run with the caller's privileges) but are never callable by anonymous visitors.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.audit_trigger() from public, anon, authenticated;
revoke execute on function public.touch_updated_at() from public, anon, authenticated;
revoke execute on function public.block_delete() from public, anon, authenticated;
revoke execute on function public.protect_issued_invoice() from public, anon, authenticated;
revoke execute on function public.protect_invoice_lines() from public, anon, authenticated;
revoke execute on function public.protect_payments() from public, anon, authenticated;
revoke execute on function public.protect_profile() from public, anon, authenticated;
revoke execute on function public.assign_client_code() from public, anon, authenticated;

revoke execute on function public.is_active_member() from public, anon;
revoke execute on function public.is_owner() from public, anon;
revoke execute on function public.has_permission(text) from public, anon;
revoke execute on function public.next_counter(text) from public, anon;
revoke execute on function public.issue_invoice(uuid) from public, anon;
revoke execute on function public.save_order(uuid, jsonb) from public, anon;
revoke execute on function public.fy_label(date) from public, anon;
grant execute on function public.is_active_member() to authenticated;
grant execute on function public.is_owner() to authenticated;
grant execute on function public.has_permission(text) to authenticated;
grant execute on function public.fy_label(date) to authenticated;

-- 2. Fixed search_path on every trigger function.
alter function public.touch_updated_at() set search_path = public;
alter function public.block_delete() set search_path = public;
alter function public.protect_issued_invoice() set search_path = public;
alter function public.protect_invoice_lines() set search_path = public;
alter function public.protect_payments() set search_path = public;
alter function public.protect_profile() set search_path = public;
alter function public.assign_client_code() set search_path = public;

-- 3. Profiles: one update policy, auth.uid() evaluated once per query.
drop policy profiles_read on public.profiles;
drop policy profiles_owner_update on public.profiles;
drop policy profiles_self_update on public.profiles;
create policy profiles_read on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_owner()));
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid()) or (select public.is_owner()))
  with check (id = (select auth.uid()) or (select public.is_owner()));

-- 4. Invoice series: separate write policies instead of an overlapping "for all".
drop policy series_write on public.invoice_series;
create policy series_insert on public.invoice_series for insert to authenticated with check ((select public.is_owner()));
create policy series_update on public.invoice_series for update to authenticated
  using ((select public.is_owner())) with check ((select public.is_owner()));

-- 5. Indexes for foreign keys.
create index if not exists overheads_order_idx on public.overheads (order_id);
create index if not exists invoice_lines_order_item_idx on public.invoice_lines (order_item_id);
create index if not exists payments_reverses_idx on public.payments (reverses_payment_id);
create index if not exists clients_created_by_idx on public.clients (created_by);
create index if not exists invoices_created_by_idx on public.invoices (created_by);
create index if not exists orders_created_by_idx on public.orders (created_by);
create index if not exists overheads_created_by_idx on public.overheads (created_by);
create index if not exists payments_created_by_idx on public.payments (created_by);
create index if not exists products_created_by_idx on public.products (created_by);
create index if not exists purchases_created_by_idx on public.purchases (created_by);
create index if not exists shipments_created_by_idx on public.shipments (created_by);
create index if not exists suppliers_created_by_idx on public.suppliers (created_by);
