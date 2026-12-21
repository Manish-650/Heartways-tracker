# Backups and recovery

The Supabase free plan has **no automatic backups**, so this project makes its own.

## 1. Nightly automatic backup (GitHub Actions)

`.github/workflows/backup.yml` runs every night at about 02:11 India time. It:

1. dumps every table and row in the `public` schema, plus the login accounts;
2. **encrypts** the file with AES-256 using a passphrase only you know (the repository is public, so
   nothing leaves unencrypted);
3. keeps it for 30 days under the repository's **Actions** tab → **Nightly backup** → a run → **Artifacts**.

It also counts as daily database activity, so it helps keep the free project awake.

### One-time setup (5 minutes)

1. **Database connection string.** Supabase dashboard → your project → **Connect** (top bar) →
   **Session pooler**. Copy the URI. It looks like
   `postgresql://postgres.<project-ref>:[YOUR-PASSWORD]@aws-0-<region>.pooler.supabase.com:5432/postgres`.
   Replace `[YOUR-PASSWORD]` with your database password. If you've forgotten it, reset it under
   Project Settings → Database. (Use the *Session pooler*: GitHub can't reach the "Direct connection".)
2. **Passphrase.** Make up a long passphrase (at least 16 characters, e.g. four random words and a number).
   **Write it down somewhere safe.** Without it, the backups can't be opened by anyone, including you.
3. GitHub → this repository → **Settings → Secrets and variables → Actions → New repository secret**:
   - `SUPABASE_DB_URL` = the connection string from step 1
   - `BACKUP_PASSPHRASE` = the passphrase from step 2
4. **Actions** tab → **Nightly backup** → **Run workflow**. After about a minute it should be green, with
   a `heartways-backup-YYYY-MM-DD` artifact.

GitHub pauses scheduled jobs in a public repository after 60 days with no commits. If you get an email
saying so, open the Actions tab and re-enable the workflow.

### Opening a backup

Download the artifact (a zip) and unzip it, then on a Mac:

```
brew install gnupg postgresql@17
gpg --decrypt heartways-2026-12-21.tar.gz.gpg > heartways.tar.gz     # asks for the passphrase
tar -xzf heartways.tar.gz      # gives heartways-public.dump and heartways-auth.dump
```

## 2. Restore into a new Supabase project

Order matters: logins first, then the business data (records point at the people who created them).

1. Create a new Supabase project and copy its **Session pooler** connection string, as above.
2. Restore the logins:
   ```
   pg_restore --data-only --no-owner -d "<connection string>" heartways-auth.dump
   ```
3. Restore the business data (tables, rules, functions and rows):
   ```
   pg_restore --no-owner --no-privileges -d "<connection string>" heartways-public.dump
   ```
   An error saying `schema "public" already exists` is expected and harmless.
4. In the Supabase SQL editor, run these once (they live outside the `public` schema, so they aren't in the dump):
   ```sql
   create trigger on_auth_user_created after insert on auth.users
     for each row execute function public.handle_new_user();
   ```
   then run the whole of `supabase/migrations/20261220000004_grants.sql`, so the app's role can read the tables.
5. Point the app at the new project: update `NEXT_PUBLIC_SUPABASE_URL` and
   `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in Netlify (Project configuration → Environment variables) and in
   `.env.local` on your Mac, then redeploy.

The restore steps were tested on a copy: invoices, payments, totals and the audit log came back identical.

## 3. Quick exports any time

**Reports & Export** in the app downloads the sales register, HSN summary, purchases, payments and profit
by order as Excel or CSV for any period. Good for your CA, and a readable copy of your records.

## What protects the data day to day

- Row Level Security: nothing is readable without an approved login.
- Financial records can't be deleted: they are cancelled, archived or reversed instead.
- Issued invoices are frozen; payments are append-only (corrections are reversal entries).
- Every change is recorded in `audit_log` with who made it and the before/after values.
- A small daily job on Netlify (`netlify/functions/keepalive.mjs`) calls the database so Supabase doesn't
  pause the project for inactivity.
