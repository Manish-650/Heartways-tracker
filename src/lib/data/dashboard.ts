import type { SupabaseClient } from "@supabase/supabase-js";
import { d, Dec, r2, sum } from "@/lib/finance/money";
import { groupByMonth, rankBy, type MonthBucket, type Ranked } from "@/lib/reports/aggregate";
import type { Period } from "@/lib/reports/period";
import type { Order } from "@/lib/types";
import { loadOrderFinancials, type OrderFinancials } from "./financials";

export interface DashboardData {
  orders: (Order & { client: { company_name: string } | null })[];
  fin: OrderFinancials[];
  /** Tax invoices issued in the period (by invoice date). */
  invoiceCount: number;
  invoicedTaxable: Dec;
  invoicedTotal: Dec;
  gstCollected: Dec;
  /** Payments received in the period (by payment date), net of reversals. */
  received: Dec;
  /** Owed on all issued tax invoices, as of today (not limited to the period). */
  outstanding: Dec;
  outstandingCount: number;
  salesByMonth: MonthBucket[];
  receivedByMonth: MonthBucket[];
  profitByMonth: MonthBucket[];
  topProducts: Ranked[];
  topClients: Ranked[];
}

type InvRow = {
  id: string;
  invoice_date: string;
  client_id: string;
  status: string;
  kind: string;
  taxable_amount: string;
  freight_inr: string;
  freight_taxable: boolean;
  cgst: string;
  sgst: string;
  igst: string;
  total: string;
  advance_inr: string;
  client: { company_name: string } | null;
};

export async function loadDashboard(supabase: SupabaseClient, period: Period): Promise<DashboardData> {
  const invSelect = "id, invoice_date, client_id, status, kind, taxable_amount, freight_inr, freight_taxable, cgst, sgst, igst, total, advance_inr, client:clients(company_name)";
  const [ordersRes, invRes, payRes, openRes] = await Promise.all([
    supabase.from("orders").select("*, client:clients(company_name)").neq("status", "cancelled").gte("order_date", period.from).lte("order_date", period.to).order("order_date", { ascending: false }),
    supabase.from("invoices").select(invSelect).eq("kind", "tax_invoice").in("status", ["issued", "sent"]).gte("invoice_date", period.from).lte("invoice_date", period.to),
    supabase.from("payments").select("payment_date, amount").gte("payment_date", period.from).lte("payment_date", period.to),
    supabase.from("invoices").select("id, total, advance_inr, payments(amount)").eq("kind", "tax_invoice").in("status", ["issued", "sent"]),
  ]);
  for (const r of [ordersRes, invRes, payRes, openRes]) if (r.error) throw new Error(r.error.message);

  const orders = (ordersRes.data ?? []) as DashboardData["orders"];
  const invoices = (invRes.data ?? []) as unknown as InvRow[];
  const payments = (payRes.data ?? []) as { payment_date: string; amount: string }[];
  const open = (openRes.data ?? []) as { id: string; total: string; advance_inr: string; payments: { amount: string }[] }[];

  const ids = invoices.map((i) => i.id);
  const linesRes = ids.length
    ? await supabase.from("invoice_lines").select("invoice_id, description, quantity, taxable_amount, order_item:order_items(product_id)").in("invoice_id", ids)
    : { data: [], error: null };
  if (linesRes.error) throw new Error(linesRes.error.message);
  const lines = (linesRes.data ?? []) as unknown as { invoice_id: string; description: string; quantity: string; taxable_amount: string; order_item: { product_id: string | null } | null }[];

  const fin = await loadOrderFinancials(supabase, orders);
  const withCosts = fin.filter((f) => !f.costsExcluded);

  const taxableOf = (i: InvRow) => d(i.taxable_amount).plus(i.freight_taxable ? d(i.freight_inr) : 0);
  const balances = open.map((i) => r2(d(i.total).minus(i.advance_inr).minus(sum(i.payments.map((p) => p.amount)))));

  return {
    orders,
    fin,
    invoiceCount: invoices.length,
    invoicedTaxable: sum(invoices.map(taxableOf)),
    invoicedTotal: sum(invoices.map((i) => i.total)),
    gstCollected: sum(invoices.flatMap((i) => [i.cgst, i.sgst, i.igst])),
    received: sum(payments.map((p) => p.amount)),
    outstanding: sum(balances.filter((b) => b.gt(0))),
    outstandingCount: balances.filter((b) => b.gt(0)).length,
    salesByMonth: groupByMonth(invoices.map((i) => ({ date: i.invoice_date, value: taxableOf(i) })), period.from, period.to),
    receivedByMonth: groupByMonth(payments.map((p) => ({ date: p.payment_date, value: p.amount })), period.from, period.to),
    profitByMonth: groupByMonth(withCosts.map((f) => ({ date: f.order.order_date, value: f.profit.grossProfit })), period.from, period.to),
    topProducts: rankBy(
      lines.map((l) => ({
        key: l.order_item?.product_id ?? `desc:${l.description.toLowerCase()}`,
        label: l.description,
        value: l.taxable_amount,
        qty: l.quantity,
      })),
      6,
    ),
    topClients: rankBy(invoices.map((i) => ({ key: i.client_id, label: i.client?.company_name ?? "Unknown client", value: taxableOf(i) })), 6),
  };
}

/** Plain numbers for the client-side charts (props must be serialisable). */
export function toChart(buckets: MonthBucket[]) {
  return buckets.map((b) => ({ label: b.label, value: b.value.toNumber(), count: b.count }));
}
