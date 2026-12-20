-- Mirror a new Supabase project, which grants the API roles nothing on tables. The migrations must grant what the
-- app needs (see 20261220000004_grants.sql); if they don't, the tests fail here just as the live app would.
grant usage on schema public to authenticated, anon;
