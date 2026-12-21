-- Example starting data for a NEW, empty database. It is fictional on purpose: this repository is public.
-- Your real company details, bank details and clients are entered in the app (Settings, Clients) and live only
-- in your Supabase database.

update public.company_settings set
  company_name = 'HEARTWAYS INNOVATIONS LLP',
  state = 'Punjab',
  state_code = '03',
  default_gst_rate = 18,
  default_payment_terms = '100% After Delivery',
  default_transport_mode = 'Courier',
  invoice_terms = 'Please make the payment in favour of "HEARTWAYS INNOVATIONS LLP".'
where id = 1;

insert into public.doc_counters (key, last_value) values ('client', 1)
on conflict (key) do update set last_value = greatest(public.doc_counters.last_value, 1);

insert into public.clients (code, company_name, billing_address, shipping_address, city, state, state_code, pincode,
                            country, gstin, payment_terms, payment_terms_days, invoice_series, phone, created_by)
values ('CL-001', 'Example Client Pvt Ltd', 'Example address, Mumbai', 'Example address, Mumbai',
  'Mumbai', 'Maharashtra', '27', '400001', 'India', '27AAACE1234F1Z5', '100% After Delivery', null, 'M', '', null)
on conflict do nothing;

-- Example: invoices up to number 18 of the M series were made before the app, so the next one is 19.
-- 'ALL' = one running number across financial years (the default; see Settings).
insert into public.invoice_series (series, fy, last_number) values ('M', 'ALL', 18)
on conflict (series, fy) do update set last_number = greatest(public.invoice_series.last_number, 18);
