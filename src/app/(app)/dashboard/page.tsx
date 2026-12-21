import Link from "next/link";
import { MonthlyColumns, RankedBars } from "@/components/charts";
import { PeriodFilter } from "@/components/period-filter";
import { OrderStatusBadge, ProfitCell } from "@/components/status";
import { Alert, buttonClass, Card, CardBody, CardHeader, EmptyState, PageHeader, StatCard, Table, Td, Th } from "@/components/ui";
import { getProfile } from "@/lib/auth";
import { loadDashboard, toChart } from "@/lib/data/dashboard";
import { loadOrderFinancials } from "@/lib/data/financials";
import { getSettings } from "@/lib/data/settings";
import { formatINR, sum } from "@/lib/finance/money";
import { periodQuery, resolvePeriod } from "@/lib/reports/period";
import { createClient } from "@/lib/supabase/server";
import type { Order } from "@/lib/types";
import { formatDate, todayISO } from "@/lib/utils";

export const metadata = { title: "Dashboard" };

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ denied?: string; period?: string; from?: string; to?: string }> }) {
  const sp = await searchParams;
  const supabase = await createClient();
  const [profile, settings] = await Promise.all([getProfile(), getSettings(supabase)]);
  const period = resolvePeriod(sp, todayISO(), settings.fy_start_month);

  const [dash, activeRes] = await Promise.all([
    loadDashboard(supabase, period),
    supabase.from("orders").select("*, client:clients(company_name)").not("status", "in", "(completed,cancelled)").order("order_date", { ascending: false }).limit(8),
  ]);
  const activeOrders = (activeRes.data ?? []) as (Order & { client: { company_name: string } | null })[];
  const activeFin = await loadOrderFinancials(supabase, activeOrders);

  const { fin } = dash;
  const withCosts = fin.filter((f) => !f.costsExcluded);
  const noCosts = fin.length - withCosts.length;
  const estimated = withCosts.filter((f) => f.profit.basis === "estimated");
  const final = withCosts.filter((f) => f.profit.basis === "final");
  const estProfit = sum(estimated.map((f) => f.profit.grossProfit));
  const actualProfit = sum(final.map((f) => f.profit.grossProfit));
  const purchase = sum(withCosts.map((f) => f.profit.purchaseCostInr));
  const logistics = sum(withCosts.map((f) => f.profit.logisticsInr));
  const completed = fin.filter((f) => f.order.status === "completed").length;
  const setupMissing = [!settings.state_code && "state code", !settings.gstin && "GSTIN", !settings.bank_account_no && "bank account number", !settings.bank_ifsc && "IFSC"].filter(Boolean);
  const q = periodQuery(period);
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

  return (
    <>
      <PageHeader
        title={`Hello${profile?.full_name ? `, ${profile.full_name.split(" ")[0]}` : ""}`}
        description={`${period.label}: ${formatDate(period.from)} – ${formatDate(period.to)}`}
        actions={<Link href="/orders/new" className={buttonClass()}>New order</Link>}
      />
      <div className="mb-4 space-y-2">
        {sp.denied && <Alert tone="red">That page is for the owner only.</Alert>}
        {profile?.role === "owner" && setupMissing.length > 0 && (
          <Alert>
            Settings still need: {setupMissing.join(", ")}. <Link href="/settings" className="font-medium underline">Fill them in</Link> before you create invoices.
          </Alert>
        )}
      </div>

      <div className="mb-5"><PeriodFilter period={period} action="/dashboard" /></div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
        <StatCard label="Invoiced sales (ex-GST)" value={formatINR(dash.invoicedTaxable)} sub={plural(dash.invoiceCount, "tax invoice")} />
        <StatCard label="GST collected" value={formatINR(dash.gstCollected)} sub="owed to the government" />
        <StatCard label="Payments received" value={formatINR(dash.received)} tone="green" />
        <StatCard label="Outstanding today" value={formatINR(dash.outstanding)} tone={dash.outstanding.gt(0) ? "orange" : "neutral"} sub={dash.outstandingCount ? plural(dash.outstandingCount, "invoice") : "nothing owed"} />
        <StatCard label="Orders" value={String(fin.length)} sub={`${completed} completed · by order date`} />
        <StatCard label="Actual gross profit" value={formatINR(actualProfit)} tone={actualProfit.isNegative() ? "red" : "green"} sub={`${plural(final.length, "order")} with final costs`} />
        <StatCard label="Estimated profit" value={formatINR(estProfit)} tone={estProfit.isNegative() ? "red" : "orange"} sub={`${plural(estimated.length, "order")} not final yet`} />
        <StatCard label="Purchase + logistics" value={formatINR(purchase.plus(logistics))} sub={`purchase ${formatINR(purchase)} · logistics ${formatINR(logistics)}`} />
      </div>
      {noCosts > 0 && (
        <p className="mt-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-600">
          {plural(noCosts, "order")} in this period {noCosts === 1 ? "has" : "have"} no purchase or shipping costs entered yet, so {noCosts === 1 ? "it's" : "they're"} left out of profit and spend.
        </p>
      )}

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Invoiced sales by month" description="Ex-GST, by invoice date" />
          <CardBody><MonthlyColumns data={toChart(dash.salesByMonth)} count={["invoice", "invoices"]} emptyText="No tax invoices in this period." /></CardBody>
        </Card>
        <Card>
          <CardHeader title="Payments received by month" description="By payment date, after reversals" />
          <CardBody><MonthlyColumns data={toChart(dash.receivedByMonth)} count={["entry", "entries"]} emptyText="No payments in this period." /></CardBody>
        </Card>
        <Card>
          <CardHeader title="Top products" description="Invoiced sales, ex-GST" />
          <CardBody>
            <RankedBars
              rows={dash.topProducts.map((p) => ({
                key: p.key,
                label: p.label,
                value: p.value.toNumber(),
                sub: p.key === "__others" ? undefined : `${p.qty.toString()} sold`,
                href: p.key.startsWith("desc:") || p.key === "__others" ? undefined : `/products/${p.key}`,
              }))}
              emptyText="No invoiced products in this period."
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Top clients" description="Invoiced sales, ex-GST" />
          <CardBody>
            <RankedBars rows={dash.topClients.map((c) => ({ key: c.key, label: c.label, value: c.value.toNumber(), href: c.key === "__others" ? undefined : `/clients/${c.key}` }))} emptyText="No invoices in this period." />
          </CardBody>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="Gross profit by month" description="Orders with costs entered, by order date" action={<Link href={`/analytics?from=${period.from}&to=${period.to}`} className="text-sm text-navy-700 underline">Profit details</Link>} />
          <CardBody>
            <MonthlyColumns
              data={toChart(dash.profitByMonth)}
              count={["order", "orders"]}
              emptyText={noCosts ? "No orders with costs entered in this period yet. Add purchase and shipping costs to see profit here." : "No orders in this period."}
            />
          </CardBody>
        </Card>
      </div>

      <Card className="mt-5">
        <CardHeader title="Active orders" description="All open orders, whatever the period" action={<Link href="/orders?status=active" className="text-sm text-navy-700 underline">See all</Link>} />
        {activeFin.length === 0 ? (
          <EmptyState title="No active orders" body="Create an order when a client sends you product links." action={<Link href="/orders/new" className={buttonClass()}>New order</Link>} />
        ) : (
          <Table>
            <thead><tr><Th>Order</Th><Th className="hidden sm:table-cell">Client</Th><Th>Status</Th><Th className="text-right">Profit</Th></tr></thead>
            <tbody>
              {activeFin.map((f) => {
                const o = activeOrders.find((x) => x.id === f.order.id)!;
                return (
                  <tr key={o.id}>
                    <Td><Link href={`/orders/${o.id}`} className="font-medium text-navy-800 hover:underline">{o.order_no}</Link><div className="text-xs text-slate-500">{formatDate(o.order_date)}</div></Td>
                    <Td className="hidden sm:table-cell">{o.client?.company_name}</Td>
                    <Td><OrderStatusBadge status={o.status} /></Td>
                    <Td className="text-right"><ProfitCell excluded={f.costsExcluded} value={f.profit.grossProfit} basis={f.profit.basis} /></Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
      <p className="mt-4 text-right text-xs"><Link href={`/reports?${q}`} className="text-navy-700 underline">Reports and Excel export for this period</Link></p>
    </>
  );
}
