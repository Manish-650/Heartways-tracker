#!/usr/bin/env bash
# Full local end-to-end run: fresh database -> local Supabase stand-in -> production build -> browser test.
# Needs: local Postgres (TEST_DATABASE_ADMIN_URL), Google Chrome, Python Playwright.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${TEST_DATABASE_ADMIN_URL:?set TEST_DATABASE_ADMIN_URL}"
DB_URL=$(scripts/local-db.sh hw_e2e | tail -1)
cleanup() { [[ -n "${MINI:-}" ]] && kill $MINI 2>/dev/null; pkill -f "next-server" 2>/dev/null; true; }
if curl -s -o /dev/null localhost:3000 || curl -s -o /dev/null localhost:54321; then echo "Ports 3000/54321 are busy: stop the old servers first."; exit 1; fi
trap cleanup EXIT
DEBUG=1 DATABASE_URL="$DB_URL" node tests/e2e/mini-supabase.mjs > /tmp/mini.log 2>&1 & MINI=$!
sleep 1
curl -sf -X POST localhost:54321/auth/v1/signup -H 'content-type: application/json' \
  -d '{"email":"owner@test.in","password":"password123","data":{"full_name":"Test Owner"}}' > /dev/null
export NEXT_PUBLIC_SUPABASE_URL=http://localhost:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=local-test-key NEXT_TELEMETRY_DISABLED=1
npx next build > /tmp/next-build.log 2>&1 || { tail -30 /tmp/next-build.log; exit 1; }
PORT=3000 npx next start > /tmp/next.log 2>&1 & APP=$!
sleep 3
DATABASE_URL="$DB_URL" python3 tests/e2e/flow.py
