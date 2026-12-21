import type { SupabaseClient } from "@supabase/supabase-js";
import { convertPurchase } from "@/lib/finance/currency";
import { d, Dec, pct, r2, sum } from "@/lib/finance/money";
import type { Order, Purchase } from "@/lib/types";
import type { Period } from "@/lib/reports/period";
import { marketplaceLabel } from "@/lib/utils";
import { loadOrderFinancials } from "./financials";

export type ColumnKind = "text" | "date" | "money" | "qty" | "pct";
export interface ReportColumn {
  key: string;
  label: string;
  kind: ColumnKind;
  /** Add this column up in the totals row. */
  total?: boolean;
}
export type Cell = string | number | null;
export interface Report {
  id: ReportId;
  title: string;
  description: string;
  columns: ReportColumn[];
  rows: Record<string, Cell>[];
  totals: Record<string, string>;
  notes: string[];
  /** Link for each row in the app, when there is one. */
  links?: (string | null)[];
}

export const REPORTS = {
  sales: { title: "Sales register (GST)", short: "Sales register", blurb: "Every tax invoice issued in the period, with taxable value and GST. Use it for GSTR-1 and GSTR-3B." },
  hsn: { title: "HSN summary", short: "HSN summary", blurb: "Invoiced quantity, taxable value and GST by HSN code, as GSTR-1 asks for." },
  purchases: { title: "Purchase register", short: "Purchases", blurb: "What you bought, from whom, in which currency, and the cost in rupees." },
  payments: { title: "Payments received", short: "Payments", blurb: "Money received from clients, by payment date. Reversals show as negative amounts." },
  profit: { title: "Profit by order", short: "Profit by order", blurb: "Sales, costs and profit for each order dated in the period. GST is never counted as income or cost." },
} as const;
export type ReportId = keyof typeof REPORTS;
export const REPORT_IDS = Object.keys(REPORTS) as ReportId[];
export function isReportId(v: string | undefined): v is ReportId {
  return !!v && v in REPORTS;
}

const money = (v: unknown) => r2(d(v as string)).toFixed(2);

function totalsFor(columns: ReportColumn[], rows: Record<string, Cell>[]) {
  const t: Record<string, string> = {};
  for (const c of columns) {
    if (!c.total) continue;
    const s = sum(rows.map((r) => (r[c.key] === null || r[c.key] === "" ? 0 : (r[c.key] as string | number))));
    t[c.key] = c.kind === "qty" ? s.toString() : s.toFixed(2);
  }
  return t;
}

function build(id: ReportId, columns: ReportColumn[], rows: Record<string, Cell>[], notes: string[] = [], links?: (string | null)[]): Report {
  return { id, title: REPORTS[id].title, description: REPORTS[id].blurb, columns, rows, totals: totalsFor(columns, rows), notes, links };
}

interface InvoiceForReport {
  id: string;
  invoice_no: string;
  invoice_date: string;
  status: string;
  place_of_supply: string;
  place_of_supply_state_code: string;
  buyer_snapshot: { name?: string; gstin?: string } | null;
  taxable_amount: string;
  freight_inr: string;
  freight_taxable: boolean;
  cgst: string;
  sgst: string;
  igst: string;
  total: string;
  advance_inr: string;
}

async function taxInvoices(supabase: SupabaseClient, p: Period) {
  const { data, error } = await supabase
    .from("invoices")
    .select("id, invoice_no, invoice_date, status, place_of_supply, place_of_supply_state_code, buyer_snapshot, taxable_amount, freight_inr, freight_taxable, cgst, sgst, igst, total, advance_inr")
    .eq("kind", "tax_invoice")
    .in("status", ["issued", "sent"])
    .gte("invoice_date", p.from)
    .lte("invoice_date", p.to)
    .order("invoice_date")
    .order("seq");
  if (error) throw new Error(error.message);
  return (data ?? []) as InvoiceForReport[];
}

async function cancelledCount(supabase: SupabaseClient, p: Period) {
  const { count } = await supabase
    .from("invoices")
    .select("id", { count: "exact", head: true })
    .eq("kind", "tax_invoice")
    .eq("status", "cancelled")
    .gte("invoice_date", p.from)
    .lte("invoice_date", p.to);
  return count ?? 0;
}

async function salesRegister(supabase: SupabaseClient, p: Period): Promise<Report> {
  const [invoices, cancelled] = await Promise.all([taxInvoices(supabase, p), cancelledCount(supabase, p)]);
  const columns: ReportColumn[] = [
    { key: "invoice_no", label: "Invoice no.", kind: "text" },
    { key: "date", label: "Date", kind: "date" },
    { key: "client", label: "Client", kind: "text" },
    { key: "gstin", label: "Client GSTIN", kind: "text" },
    { key: "pos", label: "Place of supply", kind: "text" },
    { key: "taxable", label: "Taxable value", kind: "money", total: true },
    { key: "cgst", label: "CGST", kind: "money", total: true },
    { key: "sgst", label: "SGST", kind: "money", total: true },
    { key: "igst", label: "IGST", kind: "money", total: true },
    { key: "other", label: "Non-taxable charges", kind: "money", total: true },
    { key: "total", label: "Invoice total", kind: "money", total: true },
  ];
  const rows = invoices.map((i) => {
    const freight = d(i.freight_inr);
    return {
      invoice_no: i.invoice_no,
      date: i.invoice_date,
      client: i.buyer_snapshot?.name ?? "",
      gstin: i.buyer_snapshot?.gstin ?? "",
      pos: [i.place_of_supply, i.place_of_supply_state_code && `(${i.place_of_supply_state_code})`].filter(Boolean).join(" "),
      taxable: money(d(i.taxable_amount).plus(i.freight_taxable ? freight : 0)),
      cgst: money(i.cgst),
      sgst: money(i.sgst),
      igst: money(i.igst),
      other: money(i.freight_taxable ? 0 : freight),
      total: money(i.total),
    };
  });
  const notes = ["Proforma invoices are not tax invoices and are left out."];
  if (cancelled) notes.push(`${cancelled} cancelled invoice${cancelled === 1 ? " is" : "s are"} left out.`);
  return build("sales", columns, rows, notes, invoices.map((i) => `/invoices/${i.id}`));
}

async function hsnSummary(supabase: SupabaseClient, p: Period): Promise<Report> {
  const invoices = await taxInvoices(supabase, p);
  const ids = invoices.map((i) => i.id);
  const { data, error } = ids.length
    ? await supabase.from("invoice_lines").select("invoice_id, description, hsn_code, uom, quantity, taxable_amount, gst_rate, cgst, sgst, igst, total").in("invoice_id", ids)
    : { data: [], error: null };
  if (error) throw new Error(error.message);
  type Line = { hsn_code: string; description: string; uom: string; quantity: string; taxable_amount: string; gst_rate: string; cgst: string; sgst: string; igst: string; total: string };
  const groups = new Map<string, { hsn: string; rate: string; uom: string; desc: string; qty: Dec; taxable: Dec; cgst: Dec; sgst: Dec; igst: Dec; total: Dec }>();
  for (const l of (data ?? []) as Line[]) {
    const hsn = (l.hsn_code || "").trim();
    const rate = d(l.gst_rate).toString();
    const key = `${hsn}|${rate}|${l.uom}`;
    const g = groups.get(key) ?? { hsn, rate, uom: l.uom || "Nos", desc: l.description, qty: new Dec(0), taxable: new Dec(0), cgst: new Dec(0), sgst: new Dec(0), igst: new Dec(0), total: new Dec(0) };
    g.qty = g.qty.plus(d(l.quantity));
    g.taxable = g.taxable.plus(d(l.taxable_amount));
    g.cgst = g.cgst.plus(d(l.cgst));
    g.sgst = g.sgst.plus(d(l.sgst));
    g.igst = g.igst.plus(d(l.igst));
    g.total = g.total.plus(d(l.total));
    groups.set(key, g);
  }
  const sorted = [...groups.values()].sort((a, b) => (a.hsn || "~").localeCompare(b.hsn || "~") || Number(a.rate) - Number(b.rate));
  const columns: ReportColumn[] = [
    { key: "hsn", label: "HSN", kind: "text" },
    { key: "desc", label: "Description (example)", kind: "text" },
    { key: "uqc", label: "UQC", kind: "text" },
    { key: "qty", label: "Quantity", kind: "qty", total: true },
    { key: "rate", label: "GST rate %", kind: "text" },
    { key: "taxable", label: "Taxable value", kind: "money", total: true },
    { key: "cgst", label: "CGST", kind: "money", total: true },
    { key: "sgst", label: "SGST", kind: "money", total: true },
    { key: "igst", label: "IGST", kind: "money", total: true },
    { key: "total", label: "Total value", kind: "money", total: true },
  ];
  const rows = sorted.map((g) => ({
    hsn: g.hsn || "(no HSN)",
    desc: g.desc.length > 70 ? `${g.desc.slice(0, 67)}…` : g.desc,
    uqc: g.uom.toUpperCase() === "NOS" ? "NOS" : g.uom.toUpperCase(),
    qty: g.qty.toString(),
    rate: g.rate,
    taxable: money(g.taxable),
    cgst: money(g.cgst),
    sgst: money(g.sgst),
    igst: money(g.igst),
    total: money(g.total),
  }));
  const notes: string[] = [];
  if (rows.some((r) => r.hsn === "(no HSN)")) notes.push("Some invoice lines have no HSN code. Add HSN codes to products so future invoices carry them.");
  if (invoices.some((i) => d(i.freight_inr).gt(0))) notes.push("Freight charged on invoices is not part of any product line, so it isn't in this summary.");
  return build("hsn", columns, rows, notes);
}

async function purchaseRegister(supabase: SupabaseClient, p: Period): Promise<Report> {
  const { data, error } = await supabase
    .from("purchases")
    .select("*, order_item:order_items(product_name, order:orders(id, order_no))")
    .neq("status", "cancelled")
    .gte("purchase_date", p.from)
    .lte("purchase_date", p.to)
    .order("purchase_date");
  if (error) throw new Error(error.message);
  const list = (data ?? []) as (Purchase & { order_item: { product_name: string; order: { id: string; order_no: string } | null } | null })[];
  const columns: ReportColumn[] = [
    { key: "date", label: "Date", kind: "date" },
    { key: "order", label: "Order", kind: "text" },
    { key: "product", label: "Product", kind: "text" },
    { key: "supplier", label: "Supplier", kind: "text" },
    { key: "marketplace", label: "Bought on", kind: "text" },
    { key: "qty", label: "Qty", kind: "qty", total: true },
    { key: "unit_price", label: "Unit price", kind: "text" },
    { key: "rate", label: "Exchange rate", kind: "text" },
    { key: "inr", label: "Cost (₹)", kind: "money", total: true },
    { key: "status", label: "Status", kind: "text" },
  ];
  const rows = list.map((x) => {
    const c = convertPurchase({ quantity: x.quantity, unitPrice: x.unit_price, currency: x.currency, exchangeRate: x.exchange_rate, actualInr: x.amount_inr_actual });
    return {
      date: x.purchase_date,
      order: x.order_item?.order?.order_no ?? "",
      product: x.order_item?.product_name ?? "",
      supplier: x.supplier_name,
      marketplace: marketplaceLabel(x.marketplace),
      qty: d(x.quantity).toString(),
      unit_price: `${x.currency} ${d(x.unit_price).toFixed(2)}`,
      rate: x.currency === "INR" ? "" : d(x.exchange_rate).toString(),
      inr: money(c.costInr),
      status: (x.status.charAt(0).toUpperCase() + x.status.slice(1)).replace(/_/g, " "),
    };
  });
  return build("purchases", columns, rows, ["Cancelled purchases are left out. The rupee cost is the amount actually charged when you entered it, otherwise price × exchange rate."], list.map((x) => (x.order_item?.order ? `/orders/${x.order_item.order.id}` : null)));
}

async function paymentsReport(supabase: SupabaseClient, p: Period): Promise<Report> {
  const { data, error } = await supabase
    .from("payments")
    .select("payment_date, amount, kind, method, reference, notes, invoice:invoices(id, invoice_no, kind, buyer_snapshot)")
    .gte("payment_date", p.from)
    .lte("payment_date", p.to)
    .order("payment_date")
    .order("created_at");
  if (error) throw new Error(error.message);
  type Row = { payment_date: string; amount: string; kind: string; method: string; reference: string; notes: string; invoice: { id: string; invoice_no: string; kind: string; buyer_snapshot: { name?: string } | null } | null };
  const list = (data ?? []) as unknown as Row[];
  const columns: ReportColumn[] = [
    { key: "date", label: "Date", kind: "date" },
    { key: "invoice", label: "Invoice", kind: "text" },
    { key: "client", label: "Client", kind: "text" },
    { key: "type", label: "Type", kind: "text" },
    { key: "method", label: "Method", kind: "text" },
    { key: "reference", label: "Reference", kind: "text" },
    { key: "amount", label: "Amount", kind: "money", total: true },
    { key: "notes", label: "Notes", kind: "text" },
  ];
  const rows = list.map((x) => ({
    date: x.payment_date,
    invoice: x.invoice?.invoice_no ?? "",
    client: x.invoice?.buyer_snapshot?.name ?? "",
    type: x.kind === "reversal" ? "Reversal" : x.invoice?.kind === "proforma" ? "Advance (proforma)" : x.kind === "adjustment" ? "Adjustment" : "Payment",
    method: x.method,
    reference: x.reference,
    amount: money(x.amount),
    notes: x.notes,
  }));
  return build("payments", columns, rows, [], list.map((x) => (x.invoice ? `/invoices/${x.invoice.id}` : null)));
}

async function profitByOrder(supabase: SupabaseClient, p: Period): Promise<Report> {
  const { data, error } = await supabase
    .from("orders")
    .select("*, client:clients(company_name)")
    .neq("status", "cancelled")
    .gte("order_date", p.from)
    .lte("order_date", p.to)
    .order("order_date");
  if (error) throw new Error(error.message);
  const orders = (data ?? []) as (Order & { client: { company_name: string } | null })[];
  const fin = await loadOrderFinancials(supabase, orders);
  const columns: ReportColumn[] = [
    { key: "order", label: "Order", kind: "text" },
    { key: "date", label: "Date", kind: "date" },
    { key: "client", label: "Client", kind: "text" },
    { key: "sales", label: "Sales (ex-GST)", kind: "money", total: true },
    { key: "purchase", label: "Purchase cost", kind: "money", total: true },
    { key: "logistics", label: "Logistics", kind: "money", total: true },
    { key: "gross", label: "Gross profit", kind: "money", total: true },
    { key: "overheads", label: "Order costs", kind: "money", total: true },
    { key: "net", label: "Net profit", kind: "money", total: true },
    { key: "margin", label: "Gross margin %", kind: "pct" },
    { key: "basis", label: "Costs", kind: "text" },
  ];
  const withCosts = fin.filter((f) => !f.costsExcluded);
  const rows = fin.map((f) => {
    const o = orders.find((x) => x.id === f.order.id)!;
    const ex = f.costsExcluded;
    return {
      order: o.order_no,
      date: o.order_date,
      client: o.client?.company_name ?? "",
      sales: money(f.profit.sellingValue),
      purchase: ex ? null : money(f.profit.purchaseCostInr),
      logistics: ex ? null : money(f.profit.logisticsInr),
      gross: ex ? null : money(f.profit.grossProfit),
      overheads: ex ? null : money(f.profit.overheadsInr),
      net: ex ? null : money(f.profit.netProfit),
      margin: ex || !f.profit.marginPct ? null : f.profit.marginPct.toFixed(2),
      basis: ex ? "Not entered" : f.profit.basis === "final" ? "Final" : "Estimated",
    };
  });
  const report = build("profit", columns, rows, [], orders.map((o) => `/orders/${o.id}`));
  const excluded = fin.length - withCosts.length;
  if (excluded) {
    // Totals of sales should match the profit columns, so give both figures.
    const salesWithCosts = sum(withCosts.map((f) => f.profit.sellingValue));
    report.notes.push(
      `${excluded} order${excluded === 1 ? " has" : "s have"} no purchase or shipping costs entered yet, so ${excluded === 1 ? "its" : "their"} profit is blank. Sales of orders with costs: ₹${salesWithCosts.toFixed(2)}${withCosts.length ? `, gross margin ${pct(sum(withCosts.map((f) => f.profit.grossProfit)), salesWithCosts)?.toFixed(2) ?? "—"}%` : ""}.`,
    );
  }
  return report;
}

export async function loadReport(supabase: SupabaseClient, id: ReportId, period: Period): Promise<Report> {
  switch (id) {
    case "sales": return salesRegister(supabase, period);
    case "hsn": return hsnSummary(supabase, period);
    case "purchases": return purchaseRegister(supabase, period);
    case "payments": return paymentsReport(supabase, period);
    case "profit": return profitByOrder(supabase, period);
  }
}
