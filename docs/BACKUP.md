# Backups and recovery

The Supabase **free plan has no automatic backups**, so make your own.

## Quick export (any time, no tools)
In the app (Milestone 5) CSV/Excel exports will cover orders, purchases, invoices and payments.
Until then, Supabase dashboard → **Table Editor** → each table → **Export → CSV**.

## Full database backup (recommended monthly, and before big changes)
On your Mac, with the Supabase CLI (`brew install supabase/tap/supabase`):

```
supabase login
supabase link --project-ref YOUR-PROJECT-REF      # asks for the database password
supabase db dump -f backup-$(date +%Y-%m-%d)-schema.sql
supabase db dump --data-only -f backup-$(date +%Y-%m-%d)-data.sql
```

Store both files somewhere outside Supabase (encrypted drive, private cloud folder).
An automatic weekly backup into your private GitHub repository will be set up in Milestone 6.

## Restore into a new project
1. Create a new Supabase project.
2. SQL Editor: run the schema file, then the data file (or `psql "<connection string>" -f file.sql`).
3. Point `.env.local` / hosting env vars at the new project.

## What protects the data day to day
- Row Level Security: nothing is readable without an approved login.
- Financial records cannot be deleted through the app (or even via SQL for invoices, payments, orders,
  purchases, clients, suppliers, shipments): they are cancelled, archived or reversed instead.
- Issued invoices are frozen; payments are append-only (corrections are reversal entries).
- Every insert/update/delete is recorded in `audit_log` with the user and before/after values.
