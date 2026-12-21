# Development log

## Milestone 1: Foundation (20 Dec 2026)

**Built**
- Next.js 16 app with a navy sidebar on desktop, a bottom bar and "More" menu on phones, and a PWA manifest and icons.
- Supabase schema: profiles/roles, settings, clients, suppliers, products, orders, order items, purchases
  (per-entry currency + rate snapshot + optional actual INR), shipments + weight allocation, overheads,
  invoices + lines (seller/buyer snapshots), payments (append-only), invoice series, audit log.
- Security: RLS on every table; first sign-up = owner, later sign-ups locked until approved; staff "finance"
  permission for invoices/payments; owner-only settings and audit log; no deletes of financial records;
  issued invoices frozen; payment edits blocked (reversals instead); users can't change their own access.
- `save_order` saves an order and all its lines in one transaction and links them to the product catalogue.
- `issue_invoice` assigns the next number per series + FY under a row lock.
- Login/sign-up/sign-out, pending-approval page, setup page shown when Supabase isn't connected.
- Clients (list, search, profile with orders/sales/profit/received/outstanding, archive), Suppliers (list with spend, detail with purchase history), Orders (multi-product form with live GST/IGST preview and weight
  warnings, detail with landed cost and profit per product, automatic status + audited manual override,
  cancel/reopen), Settings (company, bank, GST, FY, numbering, series counter), User Management, Dashboard summary cards.
- Financial engine (`src/lib/finance`): decimal money, weight allocation, currency, landed cost, profit /
  margin / markup, GST (IGST vs CGST+SGST, discounts, freight), invoice numbering, amount in words (lakh/crore),
  payment status, order status workflow.

**Tests**
- 39 finance tests, including the spec's sample order (₹44,300 profit, 73.83% margin, ₹70,800 invoice) and a real past invoice (₹91,568 with IGST ₹13,968).
- 15 database tests: RLS, owner/staff, concurrent invoice numbering (no duplicates), FY rollover, invoice/payment locks, audit log, atomic order save and rollback.
- 42-step browser test through the real UI (desktop and mobile).

**Decisions**
- Next.js Cache Components turned off: every page is private and live.
- Bank account number/IFSC are not in the seed file (kept out of Git); entered in Settings.
- Client codes and order numbers are assigned inside the database transaction (no gaps from failed saves).

**Next: Milestone 2**: purchase entry UI (multiple batches, USD/INR, live rate + manual override), product
link lookup, shipments with weight split and finalise, delivered quantities.

### Live database (20 Dec 2026)
- Applied migrations 1–4 and the seed to the Supabase project `Heartways` through the Supabase connection.
- Supabase advisors: fixed functions callable over the API, search_path on trigger functions, profile policy
  performance, overlapping policies and missing foreign-key indexes (migration 3). The remaining warnings are
  intentional: five functions that signed-in users may call; each checks access itself.
- The live test found that new Supabase projects grant no table privileges to signed-in users, which would have
  broken every page. Migration 4 grants them explicitly. Local tests now copy a bare project, so the same
  gap would fail the tests.
- Live check, done in a transaction that was rolled back afterwards: first user = owner and later users locked;
  order ORD-2026-27-001 saved with 2 lines; next invoice issued as 2026-27/M/19; issued invoice locked; client
  can't be deleted; locked staff see nothing and can't save; anonymous visitors are blocked.

### First run on the MacBook (21 Dec 2026)
- The project is in ~/Projects/heartways-tracker and starts with a double-click on "Start Heartways.command".
- Owner account created (Manish Kumar). The code is on GitHub at Manish-650/Heartways-tracker.
- Browser check against the live database: dashboard, clients, the Example Client Pvt Ltd profile, settings (next invoice
  2026-27/M/19), user management, and the order form preview (₹60,000 + IGST ₹10,800 = ₹70,800, 10 kg). Nothing was saved.

### Repository hygiene (21 Dec 2026)
- The repository is public: client contact details and GSTINs were replaced with fictional examples throughout
  the history. Real data lives only in the Supabase database.
- Commits are authored by Manish Kumar, with Claude credited as co-author.

## Milestone 2: Procurement and logistics (21 Dec 2026)

**Built**
- **Purchases:** record any number of purchase entries per product. Each has its own supplier (pick one or type a
  new one, which is saved to Suppliers), marketplace, link, date, quantity, price, currency (USD/INR) and locked
  exchange rate. There's an optional "rupees actually charged" field for card forex fees, plus supplier delivery
  status and dates. Purchases are cancelled, never deleted. Edits are audited.
- **Exchange rate:** a "Get rate" button fills the free central-bank reference USD→INR rate for the purchase date
  (Frankfurter). You can always type your own; the rate's source and date are stored with the purchase.
- **Purchase Tracker:** "Still to buy" list for open orders, all purchases with filters (status, currency,
  supplier, dates) and totals in rupees.
- **Product link lookup:** reads a page's public title, image and description and fills empty fields only. It
  never invents anything. Sites that block lookups (often Amazon) show a clear message. Private-network
  addresses are refused, including after redirects.
- **Logistics:** shipments numbered SHP-2026-27-###. A shipment can hold products from several orders. Each line has
  its own quantity and weight. The weight split preview updates as you type and missing weights are flagged.
  - Statuses: Planning → In transit → Arrived → Cost finalised.
  - Finalising splits the cost with the tested finance engine; the database refuses a split that doesn't add up
    exactly, then locks it. Only the owner can reopen a finalised shipment (audited).
  - "Mark contents delivered to client" can only count once.
- **Deliveries:** delivered quantity per product on the order page. Order status now follows purchases,
  shipments and deliveries automatically.

**Tests**
- 56 unit + database tests (new: shipment numbering, a split that doesn't add up is refused, a missing line is
  refused, missing weights block finalising, finalised shipments are locked, only the owner can reopen).
- Browser test, now 50 checks: the full flow through the screens. Product A bought in two USD batches, Product B in
  INR with a new supplier, a zero exchange rate refused, purchase tracker ₹13,700, shipment ₹2,000 preview split
  ₹1,200/₹800, status In Transit, then finalise, which makes profit Final at ₹44,300 and 73.83%, then delivered.
  A failed link lookup invents nothing.
- Live Supabase check, rolled back afterwards: purchases ₹13,700, SHP-2026-27-001, wrong split refused, finalised
  split locked, profit ₹44,300.

## Milestone 3: Financial engine (21 Dec 2026)

**Built**
- All order cost maths moved into one pure, unit-tested function (`src/lib/finance/order-financials.ts`). Pages
  only load rows and display the results.
- **Fixed: partly shipped products.** A product's shipping cost is final only when every unit it needs has
  travelled in finalised shipments. Before, 6 of 10 units shipped counted as final.
- **New: "No shipping cost" per product** for things bought in India and delivered without the logistics
  company. They become Final at ₹0 shipping. The switch is ignored once the product is put in a shipment.
- **Missing weights:** the shipment's cost is shared between its orders as a clearly flagged placeholder, so
  profit is never overstated, and the total is never lost or counted twice.
- **Other costs (overheads):** per order (packaging, courier to client, bank charges…) and general business costs
  (CA fees, subscriptions…). They reduce net profit, never gross. They can be cancelled but not deleted, and
  need the finance permission.
- **Order page:** profit per unit and markup for every product (desktop table and phone cards), an "Other costs"
  section, and net profit.
- **Profit & Analytics page:** sales, landed cost, actual vs estimated gross profit, order and general costs, and net
  profit with margins. It has a profit-by-order table, filters (dates, client, basis) and defaults to the current
  financial year.

**Tests**
- 68 unit + database tests (new: spec order final vs estimated, no-shipping products, the flag ignored once
  shipped, partial shipments, one product across two shipments, one shipment across two orders, missing-weight
  placeholder adds up exactly, overheads, business totals, a loss-making order).
- Browser test, now 57 checks. New: order cost ₹500 gives net ₹43,800 while gross stays ₹44,300; profit per unit
  ₹5,100 and markup 104.08%; a locally bought product marked "No shipping cost" becomes Final with ₹600 profit;
  Analytics shows sales ₹61,000, actual gross ₹44,900, and net ₹43,400 after a ₹1,000 general cost.
- Fixed during testing: the "No shipping cost" checkbox didn't respond until the server replied; the order
  status dropdown now has an accessible name.

## Milestone 4 — Invoices, payments and past invoice import (21 Dec 2026)

**Built**
- **Invoice numbering continues across financial years** by default (2025-26/M/02 was followed by 2026-27/M/03).
  A Settings switch restarts numbers every 1 April instead. The database refuses a number that already exists.
- **Tax invoices and proforma invoices** from an order. The form fills in the products and quantities not yet
  invoiced, the client's addresses, place of supply, IGST or CGST+SGST, the due date and any advance already
  paid against a proforma. Freight can be added and taxed. The server works out every amount again before saving.
- **Invoice view and PDF** in the same landscape layout as the invoices Heartways already sends: copy labels,
  receiver and consignee, GST table, bank details, advance, total and amount in words. A DejaVu font is used so ₹
  prints correctly. Drafts and cancelled invoices are watermarked.
- **Issuing** needs GSTIN and bank details in Settings. An issued invoice is locked; it can only be marked sent
  or cancelled. Cancelling needs its payments to be reversed first.
- **Payments:** full or part payments, with method and reference. A payment can't be edited or deleted; a reversal
  entry undoes it. Payments are allowed only against issued invoices. The order becomes partly paid, fully
  paid and completed by itself.
- **Payments page:** outstanding and overdue amounts, and the money received.
- **"Costs not entered" orders:** imported past orders without purchase and shipping costs are left out of
  profit and listed separately until their costs are added.
- **Import of past invoices 2025-26/M/01 – 2026-27/M/18** from the original PDFs and spreadsheets. Every amount was
  checked against the PDFs' totals. The import script lives outside this public repository because it holds
  client details.

**Tests**
- 71 unit and database tests. New: numbering continues into a new year, the yearly restart switch, a duplicate
  number is refused, draft saving replaces lines, payments need an issued invoice, cancelling needs payments
  reversed, proforma advance in the payment summary.
- Browser test extended: proforma 2026-27/M/19 with a ₹7,080 advance, tax invoice 2026-27/M/20 with the advance
  prefilled (payable ₹63,720), the PDF, a part payment and its reversal, marking sent, full payment, the order
  completing, and the next number shown as 2026-27/M/21.
- The past-invoice import was run on a fresh copy first: 17 orders, 18 invoices, sales ₹17,34,950 before GST,
  ₹20,47,241 received, nothing outstanding.

## Milestone 5 — Dashboard charts, reports, exports, product history (21 Dec 2026)

**Built**
- **Dashboard periods:** this month, last month, this financial year (the default), last financial year, all
  time, or custom dates. Picking a date switches to custom by itself.
- **Dashboard figures:** invoiced sales before GST, GST collected, payments received, what's outstanding today,
  orders, actual and estimated gross profit, and purchase + logistics spend.
- **Charts:** invoiced sales by month, payments by month, gross profit by month, top products and top clients.
  Hover or tab onto a month for its exact value; every chart has a table view. Charts are drawn at their real
  width, so text stays readable on phones.
- **Reports & export page:** sales register (GST), HSN summary, purchase register, payments received and profit
  by order, for any period. Every report downloads as Excel (real numbers and dates, live SUM totals, frozen
  header) or CSV (UTF-8, opens correctly in Excel). Cells that start with = + - @ are made safe so a product
  name can't run as a formula.
- **Products page:** the catalogue with quantity sold, last selling price, last cost and supplier. Each product
  has its sales history (price, landed cost and profit per unit), purchase history, and an editable HSN code,
  weight, link and notes. Products can be hidden from the catalogue.
- **Order form uses the catalogue:** start typing a product you've sold before and it fills in the HSN code,
  weight, link and unit, and shows the last price. It never fills in the price.

**Tests**
- 84 unit and database tests. New: period ranges (financial year in January, month across a year end, custom
  dates entered backwards), monthly totals with empty months, Others folding in rankings, CSV quoting and
  formula safety, Excel numbers, dates and SUM formulas.
- Browser test, now 99 checks. New: dashboard ₹60,000 invoiced, ₹10,800 GST, ₹70,800 received, chart tooltip
  and table view, last financial year empty, Excel download checked cell by cell, payments CSV with the
  advance and the reversal, HSN summary, profit and purchase reports, product history and HSN editing, and
  the order form filling a catalogue product.

## Milestone 6 — Online hosting, keep-awake, backups, company stamp (21 Dec 2026)

**Built**
- **Company details complete:** bank account, IFSC, branch (Mohali, Punjab), phone, email and PAN are in Settings
  (in the database only, never in this public code).
- **Company stamp and logo upload** in Settings. Images are shrunk in the browser and saved with the settings, so
  no file storage service is needed. The stamp prints above "Authorized Signatory" on new invoices and PDFs; the
  email shows in the invoice header and the bank branch under Bank Details. Only real images (PNG, JPG, WebP) or
  https links are accepted.
- **Netlify hosting** (`netlify.toml`): Netlify's free plan allows business use and pauses at its limit
  instead of charging. A test build produced the server bundle (about 30 MB, under Netlify's 50 MB limit) with the
  PDF fonts included.
- **Keep-awake:** a daily Netlify job calls a new `keepalive()` database function (returns the time and nothing
  else; visitors who aren't signed in still can't read any data), so Supabase doesn't pause the free project.
- **Nightly encrypted backups** (`.github/workflows/backup.yml`): every table and the logins are dumped with
  PostgreSQL 17 tools, encrypted with AES-256 using your passphrase, and kept for 30 days. Backup, decryption,
  a wrong passphrase being refused, and restore were tested on a copy (totals and the audit log came back identical).
- Guides: `docs/SETUP.md` (putting it online) and `docs/BACKUP.md` (backup setup, opening and restoring).

**Tests**
- 84 unit and database tests. The browser test, now 104 checks, adds: stamp upload is shrunk and saved, a
  non-image logo value is refused, and the PDF and on-screen invoice carry the stamp and bank branch.
