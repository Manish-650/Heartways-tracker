/**
 * Database tests: run against a throwaway Postgres (see scripts/test-db.sh).
 * Applies the Supabase stub + migrations + seed into a fresh database, then exercises RLS, numbering and locks.
 * Skipped when TEST_DATABASE_ADMIN_URL is not set.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ADMIN = process.env.TEST_DATABASE_ADMIN_URL;
const run = ADMIN ? describe : describe.skip;
const DB = "hw_schema_test";
const root = path.resolve(__dirname, "../..");

let admin: Client;
let url: string;
const OWNER = "00000000-0000-0000-0000-000000000001";
const STAFF = "00000000-0000-0000-0000-000000000002";

async function sql(file: string, c: Client) {
  await c.query(readFileSync(path.join(root, file), "utf8"));
}

/** Run `fn` inside a transaction as the given Supabase user (role authenticated). Rolls back if rollback=true. */
async function as<T>(uid: string | null, fn: (c: Client) => Promise<T>, opts: { commit?: boolean } = {}): Promise<T> {
  const c = new Client({ connectionString: url });
  await c.connect();
  try {
    await c.query("begin");
    await c.query("set local role authenticated");
    if (uid) await c.query("select set_config('request.jwt.claim.sub', $1, true)", [uid]);
    const out = await fn(c);
    await c.query(opts.commit ? "commit" : "rollback");
    return out;
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    await c.end();
  }
}

async function superuser<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  const c = new Client({ connectionString: url });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}


/** Deletes are refused twice: RLS has no delete policy (0 rows affected) and a trigger rejects even admin deletes. */
async function expectUndeletable(table: string, where: string, params: unknown[]) {
  const r = await as(OWNER, (c) => c.query(`delete from ${table} where ${where}`, params));
  expect(r.rowCount).toBe(0);
  await expect(superuser((c) => c.query(`delete from ${table} where ${where}`, params))).rejects.toThrow(/cannot be deleted/);
}

run("database schema", () => {
  beforeAll(async () => {
    admin = new Client({ connectionString: ADMIN });
    await admin.connect();
    await admin.query(`drop database if exists ${DB} with (force)`);
    await admin.query(`create database ${DB}`);
    const u = new URL(ADMIN!);
    u.pathname = `/${DB}`;
    url = u.toString();
    await superuser(async (c) => {
      await sql("tests/db/supabase-stub.sql", c);
      for (const f of readdirSync(path.join(root, "supabase/migrations")).sort()) await sql(`supabase/migrations/${f}`, c);
      await sql("tests/db/grants.sql", c);
      await sql("supabase/seed.sql", c);
      await c.query("insert into auth.users (id, email) values ($1, 'owner@heartways.test')", [OWNER]);
      await c.query("insert into auth.users (id, email) values ($1, 'staff@heartways.test')", [STAFF]);
    });
  });

  afterAll(async () => {
    await admin.query(`drop database if exists ${DB} with (force)`);
    await admin.end();
  });

  it("first sign-up becomes the active owner, later sign-ups are inactive staff", async () => {
    const rows = await superuser(async (c) => (await c.query("select id, role, active from profiles order by email")).rows);
    expect(rows).toEqual([
      { id: OWNER, role: "owner", active: true },
      { id: STAFF, role: "staff", active: false },
    ]);
  });

  it("seed has company details, Example Client Pvt Ltd and M series at 18", async () => {
    await as(OWNER, async (c) => {
      const s = (await c.query("select company_name, gstin, state_code, bank_account_no from company_settings")).rows[0];
      expect(s).toEqual({ company_name: "HEARTWAYS INNOVATIONS LLP", gstin: "", state_code: "03", bank_account_no: "" });
      const cl = (await c.query("select company_name, gstin, invoice_series from clients")).rows;
      expect(cl).toEqual([{ company_name: "Example Client Pvt Ltd", gstin: "27AAACE1234F1Z5", invoice_series: "M" }]);
      const ser = (await c.query("select last_number from invoice_series where series='M' and fy='ALL'")).rows[0];
      expect(ser.last_number).toBe(18);
    });
  });

  it("anonymous and inactive users see no business data", async () => {
    expect((await as(null, (c) => c.query("select * from clients"))).rowCount).toBe(0);
    expect((await as(STAFF, (c) => c.query("select * from clients"))).rowCount).toBe(0);
    await expect(as(STAFF, (c) => c.query("insert into clients (code, company_name, invoice_series) values ('X','X','X')"))).rejects.toThrow(/row-level security/);
  });

  it("users cannot activate or promote themselves", async () => {
    await expect(as(STAFF, (c) => c.query("update profiles set active = true, role='owner' where id = $1", [STAFF]))).rejects.toThrow(/own role/);
  });

  it("owner activates staff; staff can work orders but not settings or finance", async () => {
    await as(OWNER, (c) => c.query("update profiles set active = true where id = $1", [STAFF]), { commit: true });
    await as(STAFF, async (c) => {
      expect((await c.query("select * from clients")).rowCount).toBe(1);
      const upd = await c.query("update company_settings set gstin = 'HACKED'");
      expect(upd.rowCount).toBe(0); // RLS filters the row out
      await expect(c.query("select public.issue_invoice(gen_random_uuid())")).rejects.toThrow(/Not allowed/);
    });
    await expect(as(STAFF, (c) => c.query("update profiles set permissions = '{\"finance\":true}' where id = $1", [STAFF]))).rejects.toThrow(/own role, permissions/);
  });

  it("staff cannot read the audit log or other profiles", async () => {
    await as(STAFF, async (c) => {
      expect((await c.query("select * from audit_log")).rowCount).toBe(0);
      expect((await c.query("select * from profiles")).rowCount).toBe(1);
    });
  });

  // Full flow: order -> purchases -> invoice -> number -> payments
  let orderId = "";
  let itemId = "";
  let clientId = "";

  it("creates an order with items and purchases; INR purchases must use rate 1", async () => {
    await as(
      OWNER,
      async (c) => {
        clientId = (await c.query("select id from clients limit 1")).rows[0].id;
        const n = (await c.query("select public.next_counter('order') as n")).rows[0].n;
        expect(n).toBe(1);
        orderId = (await c.query("insert into orders (order_no, client_id, order_date) values ('ORD-1', $1, '2026-12-10') returning id", [clientId])).rows[0].id;
        itemId = (
          await c.query(
            "insert into order_items (order_id, line_no, product_name, hsn_code, quantity, unit_price_inr, unit_weight_kg) values ($1, 1, 'MCIO adapter', '84733030', 8, 9700, 0.25) returning id",
            [orderId],
          )
        ).rows[0].id;
        const p = await c.query(
          "insert into purchases (order_item_id, supplier_name, marketplace, quantity, unit_price, currency, exchange_rate, rate_source) values ($1,'Seller','amazon_com',8,45.5,'USD',90.123456,'manual') returning amount_original, amount_inr_computed",
          [itemId],
        );
        expect(p.rows[0]).toEqual({ amount_original: "364.0000", amount_inr_computed: "32804.94" });
      },
      { commit: true },
    );
    await expect(
      as(OWNER, (c) => c.query("insert into purchases (order_item_id, quantity, unit_price, currency, exchange_rate) values ($1, 1, 10, 'INR', 85)", [itemId])),
    ).rejects.toThrow(/inr_rate_is_one/);
  });

  it("issues invoices with the next number in the client's series, without duplicates", async () => {
    const mk = async (date: string) =>
      as(
        OWNER,
        async (c) => {
          const id = (
            await c.query("insert into invoices (series, order_id, client_id, invoice_date, total) values ('M', $1, $2, $3, 91568) returning id", [orderId, clientId, date])
          ).rows[0].id;
          await c.query(
            "insert into invoice_lines (invoice_id, line_no, description, quantity, rate, amount, taxable_amount, igst, total) values ($1,1,'MCIO adapter',8,9700,77600,77600,13968,91568)",
            [id],
          );
          return id as string;
        },
        { commit: true },
      );
    const a = await mk("2026-12-20");
    const b = await mk("2026-12-21");
    const draft = await mk("2026-12-22"); // never issued: must not consume a number
    const nextFy = await mk("2027-04-02");
    void draft;

    // issue a and b concurrently: row lock must give distinct numbers
    const [na, nb] = await Promise.all([
      as(OWNER, async (c) => (await c.query("select public.issue_invoice($1) n", [a])).rows[0].n, { commit: true }),
      as(OWNER, async (c) => (await c.query("select public.issue_invoice($1) n", [b])).rows[0].n, { commit: true }),
    ]);
    expect([na, nb].sort()).toEqual(["2026-27/M/19", "2026-27/M/20"]);
    // Default: one running number across financial years (2026-27/M/20 → 2027-28/M/21)
    const nn = await as(OWNER, async (c) => (await c.query("select public.issue_invoice($1) n", [nextFy])).rows[0].n, { commit: true });
    expect(nn).toBe("2027-28/M/21");
    // Optional yearly restart
    await superuser((c) => c.query("update company_settings set invoice_number_reset_yearly = true"));
    const y = await mk("2027-05-01");
    const ny = await as(OWNER, async (c) => (await c.query("select public.issue_invoice($1) n", [y])).rows[0].n, { commit: true });
    expect(ny).toBe("2027-28/M/1");
    await superuser((c) => c.query("update company_settings set invoice_number_reset_yearly = false"));

    await expect(as(OWNER, (c) => c.query("select public.issue_invoice($1)", [a]))).rejects.toThrow(/already issued/);
  });

  it("locks issued invoices and their lines", async () => {
    const inv = await as(OWNER, async (c) => (await c.query("select id from invoices where invoice_no = '2026-27/M/19'")).rows[0].id);
    await expect(as(OWNER, (c) => c.query("update invoices set total = 1 where id = $1", [inv]))).rejects.toThrow(/locked/);
    await expect(as(OWNER, (c) => c.query("update invoice_lines set rate = 1 where invoice_id = $1", [inv]))).rejects.toThrow(/issued invoice/);
    await expectUndeletable("invoices", "id = $1", [inv]);
    // status may move to sent
    await as(OWNER, (c) => c.query("update invoices set status='sent', sent_at=now() where id = $1", [inv]), { commit: true });
  });

  it("payments are append-only; corrections are reversals", async () => {
    const inv = await as(OWNER, async (c) => (await c.query("select id from invoices where invoice_no = '2026-27/M/19'")).rows[0].id);
    const pid = await as(
      OWNER,
      async (c) => (await c.query("insert into payments (invoice_id, amount, method) values ($1, 50000, 'NEFT') returning id", [inv])).rows[0].id,
      { commit: true },
    );
    await expect(as(OWNER, (c) => c.query("update payments set amount = 1 where id = $1", [pid]))).rejects.toThrow(/cannot be edited/);
    await expectUndeletable("payments", "id = $1", [pid]);
    await expect(as(OWNER, (c) => c.query("insert into payments (invoice_id, amount, kind) values ($1, 100, 'reversal')", [inv]))).rejects.toThrow(/payment_sign/);
    await as(OWNER, (c) => c.query("insert into payments (invoice_id, amount, kind, reverses_payment_id) values ($1, -50000, 'reversal', $2)", [inv, pid]), { commit: true });
    const net = await as(OWNER, async (c) => (await c.query("select sum(amount) s from payments where invoice_id = $1", [inv])).rows[0].s);
    expect(net).toBe("0.00");
  });

  it("blocks deleting clients and records every change in the audit log with the user", async () => {
    await expectUndeletable("clients", "id = $1", [clientId]);
    await as(OWNER, (c) => c.query("update clients set notes = 'audited' where id = $1", [clientId]), { commit: true });
    const log = await as(OWNER, async (c) =>
      (await c.query("select action, changed_by, old_data->>'notes' o, new_data->>'notes' n from audit_log where table_name='clients' and action='UPDATE' order by id desc limit 1")).rows[0],
    );
    expect(log).toEqual({ action: "UPDATE", changed_by: OWNER, o: "", n: "audited" });
  });

  it("order lines with purchases cannot be removed", async () => {
    await expect(as(OWNER, (c) => c.query("delete from order_items where id = $1", [itemId]))).rejects.toThrow(/foreign key/);
  });

  it("save_order creates an order with several products atomically and builds the product catalogue", async () => {
    const payload = (items: object[]) => ({ client_id: clientId, order_date: "2026-12-18", notes: "", items });
    const a = { product_name: "Product A", quantity: 3, unit_price_inr: 10000, unit_weight_kg: 2 };
    const b = { product_name: "Product B", quantity: 2, unit_price_inr: 15000, unit_weight_kg: 2 };
    const id = await as(OWNER, async (c) => (await c.query("select public.save_order(null, $1) id", [payload([a, b])])).rows[0].id, { commit: true });
    const rows = await as(OWNER, async (c) => (await c.query("select o.order_no, i.line_no, i.product_name, i.product_id is not null linked from orders o join order_items i on i.order_id=o.id where o.id=$1 order by line_no", [id])).rows);
    expect(rows.map((r) => [r.line_no, r.product_name, r.linked])).toEqual([[1, "Product A", true], [2, "Product B", true]]);
    expect(rows[0].order_no).toBe("ORD-2026-27-001");

    // A second order for "Product A" reuses the catalogue entry
    await as(OWNER, (c) => c.query("select public.save_order(null, $1)", [payload([a])]), { commit: true });
    const n = await as(OWNER, async (c) => (await c.query("select count(*)::int n from products where name='Product A'")).rows[0].n);
    expect(n).toBe(1);

    // Edit: swap order, drop B, add C
    const items = await as(OWNER, async (c) => (await c.query("select id, product_name from order_items where order_id=$1 order by line_no", [id])).rows);
    const c2 = { product_name: "Product C", quantity: 1, unit_price_inr: 500 };
    await as(OWNER, (c) => c.query("select public.save_order($1, $2)", [id, payload([c2, { ...a, id: items[0].id }])]), { commit: true });
    const after = await as(OWNER, async (c) => (await c.query("select line_no, product_name from order_items where order_id=$1 order by line_no", [id])).rows);
    expect(after).toEqual([{ line_no: 1, product_name: "Product C" }, { line_no: 2, product_name: "Product A" }]);
  });

  it("save_order rolls back entirely if a removed line already has purchases", async () => {
    const before = await as(OWNER, async (c) => (await c.query("select count(*)::int n from order_items where order_id=$1", [orderId])).rows[0].n);
    await expect(
      as(OWNER, (c) => c.query("select public.save_order($1, $2)", [orderId, { client_id: clientId, items: [{ product_name: "New line", quantity: 1, unit_price_inr: 1 }] }])),
    ).rejects.toThrow(/foreign key/);
    const after = await as(OWNER, async (c) => (await c.query("select count(*)::int n from order_items where order_id=$1", [orderId])).rows[0].n);
    expect(after).toBe(before);
  });

  it("save_order rejects an empty order and inactive users", async () => {
    await expect(as(OWNER, (c) => c.query("select public.save_order(null, $1)", [{ client_id: clientId, items: [] }]))).rejects.toThrow(/at least one product/);
    await expect(as(null, (c) => c.query("select public.save_order(null, $1)", [{ client_id: clientId, items: [{}] }]))).rejects.toThrow(/Not allowed/);
  });

  it("shipments: numbered automatically, saved atomically, split must reconcile, finalised is locked", async () => {
    const items = await as(OWNER, async (c) =>
      (await c.query("select distinct on (product_name) id, quantity, unit_weight_kg from order_items where product_name in ('Product A','Product C') order by product_name, created_at")).rows);
    const payload = {
      provider: "Agency", total_cost_inr: 1000, shipment_date: "2026-12-21", status: "in_transit",
      items: items.map((i) => ({ order_item_id: i.id, quantity: i.quantity, unit_weight_kg: i.unit_weight_kg ?? 1 })),
    };
    const sid = await as(OWNER, async (c) => (await c.query("select public.save_shipment(null, $1) id", [payload])).rows[0].id, { commit: true });
    const no = await as(OWNER, async (c) => (await c.query("select shipment_no from shipments where id=$1", [sid])).rows[0].shipment_no);
    expect(no).toBe("SHP-2026-27-001");

    // wrong total rejected, nothing saved
    const bad = items.map((i, k) => ({ order_item_id: i.id, allocated_cost_inr: k === 0 ? 600 : 300 }));
    await expect(as(OWNER, (c) => c.query("select public.finalise_shipment($1, $2)", [sid, JSON.stringify(bad)]))).rejects.toThrow(/does not add up/);
    // missing a line rejected
    await expect(as(OWNER, (c) => c.query("select public.finalise_shipment($1, $2)", [sid, JSON.stringify([{ order_item_id: items[0].id, allocated_cost_inr: 1000 }])]))).rejects.toThrow(/every product/);

    const good = items.map((i, k) => ({ order_item_id: i.id, allocated_cost_inr: k === 0 ? 700 : 300 }));
    await as(OWNER, (c) => c.query("select public.finalise_shipment($1, $2)", [sid, JSON.stringify(good)]), { commit: true });
    const st = await as(OWNER, async (c) => (await c.query("select status from shipments where id=$1", [sid])).rows[0].status);
    expect(st).toBe("finalised");

    // locked: no direct edits, no re-save, no line deletes
    await expect(as(OWNER, (c) => c.query("update shipment_items set allocated_cost_inr = 1 where shipment_id=$1", [sid]))).rejects.toThrow(/finalised/);
    await expect(as(OWNER, (c) => c.query("select public.save_shipment($1, $2)", [sid, payload]))).rejects.toThrow(/already finalised/);

    // staff can't reopen; owner can, which clears the split
    await expect(as(STAFF, (c) => c.query("select public.reopen_shipment($1)", [sid]))).rejects.toThrow(/Only the owner/);
    await as(OWNER, (c) => c.query("select public.reopen_shipment($1)", [sid]), { commit: true });
    const after = await as(OWNER, async (c) => (await c.query("select s.status, count(si.allocated_cost_inr)::int n from shipments s join shipment_items si on si.shipment_id=s.id where s.id=$1 group by s.status", [sid])).rows[0]);
    expect(after).toEqual({ status: "arrived", n: 0 });
  });

  it("shipments need weights before finalising", async () => {
    const item = await as(OWNER, async (c) => (await c.query("select id from order_items where product_name='Product C' limit 1")).rows[0].id);
    const sid = await as(OWNER, async (c) =>
      (await c.query("select public.save_shipment(null, $1) id", [{ provider: "X", total_cost_inr: 100, items: [{ order_item_id: item, quantity: 1, unit_weight_kg: null }] }])).rows[0].id, { commit: true });
    await expect(as(OWNER, (c) => c.query("select public.finalise_shipment($1, $2)", [sid, JSON.stringify([{ order_item_id: item, allocated_cost_inr: 100 }])]))).rejects.toThrow(/needs a weight/);
  });

  it("invoice drafts: saved atomically, must add up, payments only once issued, cancel needs payments reversed", async () => {
    const item = await as(OWNER, async (c) => (await c.query("select id from order_items where order_id=$1 limit 1", [orderId])).rows[0].id);
    const line = { order_item_id: item, description: "MCIO adapter", hsn_code: "84733030", uom: "Nos", quantity: 8, rate: 9700, amount: 77600, discount: 0, taxable_amount: 77600, gst_rate: 18, cgst: 0, sgst: 0, igst: 13968, total: 91568 };
    const head = { series: "M", order_id: orderId, client_id: clientId, kind: "tax_invoice", invoice_date: "2026-12-22", tax_type: "inter_state",
      amount: 77600, discount: 0, taxable_amount: 77600, cgst: 0, sgst: 0, igst: 13968, total: 91568, lines: [line] };

    // totals that don't add up are refused
    await expect(as(OWNER, (c) => c.query("select public.save_invoice_draft(null, $1)", [{ ...head, total: 91000 }]))).rejects.toThrow(/do not add up/);
    // staff without finance permission can't create invoices
    await expect(as(STAFF, (c) => c.query("select public.save_invoice_draft(null, $1)", [head]))).rejects.toThrow(/Not allowed/);

    const id = await as(OWNER, async (c) => (await c.query("select public.save_invoice_draft(null, $1) id", [head])).rows[0].id, { commit: true });
    // freight + its GST must be reflected in the header
    await as(OWNER, (c) => c.query("select public.save_invoice_draft($1, $2)", [id, { ...head, freight_inr: 100, igst: 13986, total: 91686 }]), { commit: true });
    const t = await as(OWNER, async (c) => (await c.query("select total, igst, (select count(*)::int from invoice_lines where invoice_id=$1) n from invoices where id=$1", [id])).rows[0]);
    expect(t).toEqual({ total: "91686.00", igst: "13986.00", n: 1 });

    await expect(as(OWNER, (c) => c.query("insert into payments (invoice_id, amount) values ($1, 100)", [id]))).rejects.toThrow(/issued invoice/);
    const no = await as(OWNER, async (c) => (await c.query("select public.issue_invoice($1) n", [id])).rows[0].n, { commit: true });
    expect(no).toBe("2026-27/M/22");
    await expect(as(OWNER, (c) => c.query("select public.save_invoice_draft($1, $2)", [id, head]))).rejects.toThrow(/Only draft/);

    const pid = await as(OWNER, async (c) => (await c.query("insert into payments (invoice_id, amount) values ($1, 1000) returning id", [id])).rows[0].id, { commit: true });
    await expect(as(OWNER, (c) => c.query("update invoices set status='cancelled' where id=$1", [id]))).rejects.toThrow(/Reverse them/);
    await as(OWNER, (c) => c.query("insert into payments (invoice_id, amount, kind, reverses_payment_id) values ($1, -1000, 'reversal', $2)", [id, pid]), { commit: true });
    await as(OWNER, (c) => c.query("update invoices set status='cancelled', cancel_reason='test' where id=$1", [id]), { commit: true });
  });
});
