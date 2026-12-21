# Setup: connect your free Supabase database

> **Heartways status (20 Dec 2026):** steps 1–2 are done. The live project is `Heartways`
> (`rqjdpuedizybcqyhqvej`) and has all 4 migrations and the seed data. `.env.local` is in the delivered zip.
> Still to do: steps 3, 5 and 6.

Takes about 10 minutes. Everything here is on free plans.

## 1. Create the Supabase project
1. Sign up at https://supabase.com (free plan).
2. **New project** → name `heartways`, choose a strong database password (save it in your password manager), region **Mumbai (ap-south-1)**.
3. Wait until the project is ready.

## 2. Create the tables
1. In the project: **SQL Editor → New query**.
2. Open `supabase/setup-all.sql` from this repository, copy all of it, paste, press **Run**.
3. You should see "Success. No rows returned". Run it only once.

It creates every table, the security rules, the audit log and fictional example data (this repository is public;
enter your real company, bank and client details in the app afterwards),
Example Client Pvt Ltd as the first client, and the M series continuing from 18 (next invoice: 2026-27/M/19).

## 3. Auth settings
**Authentication → Sign In / Providers → Email**:
- Keep Email enabled.
- Easiest for a private app: turn **Confirm email** OFF (otherwise you must click a link in a confirmation email first).

**Authentication → URL Configuration**: set **Site URL** to where the app runs
(`http://localhost:3000` for now; your hosted address later).

## 4. Connect the app
**Project Settings → API**: copy the **Project URL** and the **Publishable key**.
Create `.env.local` in the project folder:

```
NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

Never use the `service_role` / secret key anywhere in this app.

## 5. Run it
Requires Node.js 20+ (`brew install node` on a Mac).

```
npm install
npm run dev
```

Open http://localhost:3000 → **Create an account**. The first account becomes the owner.
Then go to **Settings** and enter the bank account number and IFSC (they are deliberately not stored in the code).

## 6. Lock sign-ups (after you and your partner have accounts)
**Authentication → Sign In / Providers → Allow new users to sign up: OFF.**
Later accounts can still be added from Supabase → Authentication → Users → **Add user**; they appear in
User Management as Locked until you approve them.

## 7. Put it online (Netlify, free)
Netlify's free plan allows business use and never charges: at its monthly limit the site pauses until the
next month. For one or two people using it daily, the app uses only a small part of the limit.

1. Sign up at https://app.netlify.com with **GitHub**.
2. **Add new project → Import an existing project → GitHub →** `Manish-650/Heartways-tracker`.
   Netlify reads `netlify.toml`; keep the suggested build settings.
3. Before deploying, add two **environment variables** (same values as `.env.local`):
   `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
4. **Deploy.** You get an address like `https://heartways-tracker.netlify.app` (you can rename it under
   Project configuration → General → Project name).
5. Supabase → **Authentication → URL Configuration**: set **Site URL** to the Netlify address and add
   `https://<your-site>.netlify.app/**` under **Redirect URLs** (keep `http://localhost:3000/**` for the Mac copy).
   This is only needed for sign-up confirmation emails.
6. Open the address on your phone and choose **Add to Home Screen**: it opens like an app.

Every push to the `main` branch on GitHub redeploys the site automatically. Each deploy uses 15 of the 300
free monthly credits, so roughly 15–20 deploys a month fit comfortably alongside daily use.

## Keeping the free project awake
Supabase pauses free projects after about a week with no database activity. Two things prevent this:
- A small daily job on Netlify (`netlify/functions/keepalive.mjs`) calls the database once a day.
- The nightly backup on GitHub (see `docs/BACKUP.md`) also reads the database.

A paused project can still be restored from the Supabase dashboard; no data is lost.
