-- Milestone 3: products delivered without the logistics company (e.g. bought on Amazon.in and sent straight to the
-- client). Their shipping cost is final at ₹0 unless they're later put in a shipment.
alter table public.order_items add column if not exists no_logistics boolean not null default false;

-- Overheads are reported by date.
create index if not exists overheads_date_idx on public.overheads (expense_date);
