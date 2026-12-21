import Link from "next/link";
import { Money } from "@/components/money";
import { OverheadForm, OverheadList, type OverheadRow } from "@/components/overheads";
import { BasisBadge } from "@/components/status";
import { buttonClass, Card, CardBody, CardHeader, EmptyState, PageHeader, Select, StatCard, Table, Td, Th } from "@/components/ui";
import { can, requireMember } from "@/lib/auth";
import { loadOrderFinancials } from "@/lib/data/financials";
import { getSettings } from "@/lib/data/settings";
import { financialYearRange } from "@/lib/finance/invoice-number";
import { formatINR, formatPct, pct, sum } from "@/lib/finance/money";
import { businessProfit } from "@/lib/finance/order-financials";
import { createClient } from "@/lib/supabase/server";
import type { Order } from "@/lib/types";
import { formatDate, todayISO } from "@/lib/utils";

export const metadata = { title: "Profit & analytics" };

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; client?: string; basis?: string }> }) {
  const profile = await requireMember();
  const sp = await searchParams;
  const supabase = await createClient();
  const settings = await getSettings(supabase);
  const fy = financialYearRange(todayISO(), settings.fy_start_month);
  const from = sp.from || fy.from;
  const to = sp.to || fy.to;

  let q = supabase.from("orders").select("*, client:clients(company_name)").neq("status", "cancelled").gte("order_date", from).lte("order_date", to).order("order_date", { ascending: false });
  if (sp.client) q = q.eq("client_id", sp.client);
  const [{ data }, { data: clients }, { data: ohRows }] = await Promise.all([
    q,
    supabase.from("clients").select("id, company_name").order("company_name"),
    supabase.from("overheads").select("*").is("order_id", null).gte("expense_date", from).lte("expense_date", to).order("expense_date", { ascending: false }),
  ]);
  const orders = (data ?? []) as (Order & { client: { company_name: string } })[];
  let fin = await loadOrderFinancials(supabase, orders);
  const noCosts = fin.filter((f) => f.costsExcluded);
  fin = fin.filter((f) => !f.costsExcluded);
  if (sp.basis === "final") fin = fin.filter((f) => f.profit.basis === "final");
  if (sp.basis === "estimated") fin = fin.filter((f) => f.profit.basis === "estimated");
  const general = ((ohRows ?? []) as OverheadRow[]).filter((r) => !r.cancelled);
  // General overheads only make sense against the whole business, not one client.
  const b = businessProfit(fin.map((f) => f.profit), sp.client ? [] : general.map((g) => g.amount_inr));
  const canFinance = can(profile, "finance");

  return (
    <>
      <PageHeader title="Profit & analytics" description={`Orders dated ${formatDate(from)} – ${formatDate(to)} (by order date). General costs by their own date. GST is never counted.`} />
      <form className="mb-5 grid gap-2 sm:flex sm:flex-wrap sm:items-end">
        <label className="text-xs text-slate-500">From<input type="date" name="from" defaultValue={from} className="ml-1 h-10 rounded-lg border border-slate-300 px-2 text-sm" /></label>
        <label className="text-xs text-slate-500">To<input type="date" name="to" defaultValue={to} className="ml-1 h-10 rounded-lg border border-slate-300 px-2 text-sm" /></label>
        <Select name="client" defaultValue={sp.client ?? ""} className="sm:w-56">
          <option value="">All clients</option>
          {(clients ?? []).map((c) => <option key={c.id} value={c.id}>{c.company_name}</option>)}
        </Select>
        <Select name="basis" defaultValue={sp.basis ?? ""} className="sm:w-48">
          <option value="">Estimated + final</option>
          <option value="final">Final only</option>
          <option value="estimated">Estimated only</option>
        </Select>
        <button className={buttonClass("secondary")}>Apply</button>
        <Link href="/analytics" className="self-center text-xs text-navy-700 underline">This financial year</Link>
      </form>

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Sales (ex-GST)" value={formatINR(b.sales)} sub={`${fin.length} order${fin.length === 1 ? "" : "s"}`} />
        <StatCard label="Landed cost" value={formatINR(b.landed)} sub={`purchase ${formatINR(b.purchase)} · logistics ${formatINR(b.logistics)}`} />
        <StatCard label="Actual gross profit" value={formatINR(b.grossActual)} tone={b.grossActual.isNegative() ? "red" : "green"} sub={`${b.actualCount} order${b.actualCount === 1 ? "" : "s"} with final costs`} />
        <StatCard label="Estimated gross profit" value={formatINR(b.grossEstimated)} tone={b.grossEstimated.isNegative() ? "red" : "orange"} sub={`${b.estimatedCount} still estimated`} />
        <StatCard label="Order costs (overheads)" value={formatINR(b.orderOverheads)} />
        <StatCard label="General business costs" value={formatINR(b.generalOverheads)} sub={sp.client ? "not shown per client" : undefined} />
        <StatCard label="Net profit" value={formatINR(b.net)} tone={b.net.isNegative() ? "red" : "green"} sub="gross − all other costs" />
        <StatCard label="Gross margin" value={formatPct(pct(b.gross, b.sales))} sub={`net ${formatPct(pct(b.net, b.sales))}`} />
      </div>

      {noCosts.length > 0 && (
        <p className="mb-4 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-600">
          {noCosts.length} order{noCosts.length === 1 ? "" : "s"} in this period ({formatINR(sum(noCosts.map((f) => f.profit.sellingValue)))} sales) {noCosts.length === 1 ? "has" : "have"} no purchase or shipping costs entered yet, so {noCosts.length === 1 ? "it's" : "they're"} left out of these figures. Add the costs on each order to include {noCosts.length === 1 ? "it" : "them"}.
        </p>
      )}
      <Card className="mb-5">
        <CardHeader title="Profit by order" description="Estimated until every product is fully bought and its shipping cost is final." />
        {fin.length === 0 ? (
          <EmptyState title="No orders in this period" />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Order</Th>
                <Th className="hidden md:table-cell">Client</Th>
                <Th className="text-right">Sales</Th>
                <Th className="hidden sm:table-cell text-right">Landed</Th>
                <Th className="text-right">Gross</Th>
                <Th className="hidden lg:table-cell text-right">Margin</Th>
                <Th className="hidden lg:table-cell text-right">Markup</Th>
                <Th className="hidden md:table-cell text-right">Other costs</Th>
                <Th className="text-right">Net (order)</Th>
                <Th>Basis</Th>
              </tr>
            </thead>
            <tbody>
              {fin.map((f) => {
                const o = orders.find((x) => x.id === f.order.id)!;
                return (
                  <tr key={o.id}>
                    <Td><Link href={`/orders/${o.id}`} className="font-medium text-navy-800 hover:underline">{o.order_no}</Link><div className="text-xs text-slate-500">{formatDate(o.order_date)}</div></Td>
                    <Td className="hidden md:table-cell">{o.client?.company_name}</Td>
                    <Td className="text-right"><Money value={f.profit.sellingValue} /></Td>
                    <Td className="hidden sm:table-cell text-right"><Money value={f.profit.landedCost} /></Td>
                    <Td className="text-right"><Money value={f.profit.grossProfit} profit /></Td>
                    <Td className="hidden lg:table-cell text-right tabular-nums">{formatPct(f.profit.marginPct)}</Td>
                    <Td className="hidden lg:table-cell text-right tabular-nums">{formatPct(f.profit.markupPct)}</Td>
                    <Td className="hidden md:table-cell text-right"><Money value={f.profit.overheadsInr} /></Td>
                    <Td className="text-right"><Money value={f.profit.netProfit} profit /></Td>
                    <Td><BasisBadge basis={f.profit.basis} /></Td>
                  </tr>
                );
              })}
              <tr className="font-semibold">
                <Td>Total</Td>
                <Td className="hidden md:table-cell" />
                <Td className="text-right"><Money value={b.sales} /></Td>
                <Td className="hidden sm:table-cell text-right"><Money value={b.landed} /></Td>
                <Td className="text-right"><Money value={b.gross} profit /></Td>
                <Td className="hidden lg:table-cell text-right tabular-nums">{formatPct(pct(b.gross, b.sales))}</Td>
                <Td className="hidden lg:table-cell text-right tabular-nums">{formatPct(pct(b.gross, b.landed))}</Td>
                <Td className="hidden md:table-cell text-right"><Money value={b.orderOverheads} /></Td>
                <Td className="text-right"><Money value={sum(fin.map((f) => f.profit.netProfit))} profit /></Td>
                <Td />
              </tr>
            </tbody>
          </Table>
        )}
      </Card>

      <Card>
        <CardHeader title="General business costs" description="Costs not tied to one order: CA fees, subscriptions, rent… They reduce the business's net profit." />
        <CardBody className="space-y-4">
          <OverheadList rows={(ohRows ?? []) as OverheadRow[]} canEdit={canFinance} />
          {canFinance && <OverheadForm today={todayISO()} />}
        </CardBody>
      </Card>
      <p className="mt-4 text-xs text-slate-500">Charts, CSV/Excel exports and product/supplier reports arrive in Milestone 5.</p>
    </>
  );
}
