# Heartways Business Tracker

Private business management app for **Heartways Innovations LLP**: client orders → supplier purchases (USD/INR)
→ logistics → landed cost → profit → GST invoice → payments.

**Stack:** Next.js 16 · TypeScript · Tailwind · Supabase (Postgres, Auth, Row Level Security) · Decimal.js · Zod.
Installable on phones as a web app (PWA).

→ First-time setup: [docs/SETUP.md](docs/SETUP.md) · Backups: [docs/BACKUP.md](docs/BACKUP.md) · Progress: [docs/DEVELOPMENT_LOG.md](docs/DEVELOPMENT_LOG.md)

## Money rules built in
- Customer prices are GST-exclusive. GST is never revenue or profit.
- IGST when the client is in another state (Punjab → Maharashtra), CGST + SGST when in Punjab, or none, chosen per invoice.
- No GST input credit is assumed: every purchase, shipping and customs rupee is a cost.
- Each purchase stores its own exchange-rate snapshot (and optionally the actual INR your bank charged), so history never changes.
- Logistics is split by each product's total weight; rounding goes to the last line so totals always reconcile; a missing weight blocks the split instead of guessing.
- Profit is **Estimated** until every unit is bought and the shipment cost is finalised.
- Invoice numbers: `FY/SERIES/NUMBER` per client series (M for Example Client Pvt Ltd), assigned only when an invoice is issued, under a database lock.

## Commands
```
npm run dev          # local app on http://localhost:3000
npm test             # financial engine tests (+ DB tests if TEST_DATABASE_ADMIN_URL is set)
npm run test:e2e     # full browser test against a local Postgres (see tests/e2e)
npm run typecheck
npm run build
npm run setup-sql    # regenerate supabase/setup-all.sql from migrations + seed
```

## Layout
```
src/lib/finance/        all money logic (pure, unit-tested)
src/lib/data/           loads orders and feeds them through the finance engine
src/app/(app)/          pages: dashboard, orders, clients, suppliers, settings, users …
src/proxy.ts            refreshes the login session, redirects signed-out visitors
supabase/migrations/    database schema, security rules, audit, numbering
supabase/seed.sql       company + Example Client Pvt Ltd + M series at 18
tests/db/               database tests (RLS, numbering, locks)
tests/e2e/              browser test + a local stand-in for Supabase used only for testing
```
