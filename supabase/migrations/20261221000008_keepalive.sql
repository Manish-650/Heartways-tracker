-- A harmless function anyone may call, used by the daily keep-awake job so the free project isn't paused.
-- It reads no data and returns only the server time.
create or replace function public.keepalive() returns timestamptz
language sql stable security invoker set search_path = '' as $$ select now() $$;
revoke execute on function public.keepalive() from public;
grant execute on function public.keepalive() to anon, authenticated;
