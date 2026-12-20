#!/usr/bin/env bash
# Recreate a local test database from the migrations + seed (needs a local Postgres; used by the test harness).
set -euo pipefail
ADMIN_URL="${TEST_DATABASE_ADMIN_URL:?set TEST_DATABASE_ADMIN_URL, e.g. postgresql://postgres@localhost:5432/postgres}"
DB="${1:-hw_local}"
cd "$(dirname "$0")/.."
psql "$ADMIN_URL" -q -c "drop database if exists $DB with (force)" -c "create database $DB"
DB_URL=$(node -e 'const u=new URL(process.argv[1]); u.pathname="/"+process.argv[2]; console.log(u.toString())' "$ADMIN_URL" "$DB")
for f in tests/db/supabase-stub.sql supabase/migrations/*.sql tests/db/grants.sql supabase/seed.sql; do
  psql "$DB_URL" -q -v ON_ERROR_STOP=1 -f "$f"
done
echo "$DB_URL"
