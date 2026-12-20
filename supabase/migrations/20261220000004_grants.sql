-- Explicit table privileges. Newer Supabase projects don't grant anything to the API roles automatically, so the
-- app states exactly what it needs. Row Level Security still decides which rows each person can touch.
grant usage on schema public to authenticated, anon;

grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- Written only by security-definer functions/triggers, never directly.
revoke insert, update, delete on public.audit_log from authenticated;
revoke insert, update, delete on public.doc_counters from authenticated;

-- Anonymous visitors get nothing.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;

-- Tables added by future migrations get the same treatment.
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant usage, select on sequences to authenticated;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke execute on functions from anon, public;
