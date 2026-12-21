import Link from "next/link";
import { Money } from "@/components/money";
import { OrderStatusBadge, ProfitCell } from "@/components/status";
import { Alert, buttonClass, Card, CardHeader, EmptyState, PageHeader, StatCard, Table, Td, Th } from "@/components/ui";
import { getProfile } from "@/lib/auth";
import { loadOrderFinancials } from "@/lib/data/financials";
import { getSettings } from "@/lib/data/settings";
import { formatINR, sum } from "@/lib/finance/money";
import { createClient } from "@/lib/supabase/server";
import type { Order } from "@/lib/types";
import { formatDate } from "@/lib/utils";

export const metadata = { title: "Dashboard" };

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ denied?: string }> }) {
  const { denied } = await searchParams;
  const supabase = await createClient();
  const [profile, settings, { data }] = await Promise.all([
    getProfile(),
    getSettings(supabase),
    supabase.from("orders").select("*, client:clients(company_name)").order("order_date", { ascending: false }),
  ]);
  const orders = (data ?? []) as (Order & { client: { company_name: string } })[];
  const fin = await loadOrderFinancials(supabase, orders);
  const live = fin.filter((f) => f.order.status !== "cancelled");
  const active = live.filter((f) => f.order.status !== "completed");
  const completed = live.filter((f) => f.order.status === "completed");
  const withCosts = live.filter((f) => !f.costsExcluded);
  const noCosts = live.filter((f) => f.costsExcluded);
  const estimated = withCosts.filter((f) => f.profit.basis === "estimated");
  const final = withCosts.filter((f) => f.profit.basis === "final");

  const sales = sum(live.map((f) => f.profit.sellingValue));
  const invoiced = sum(live.map((f) => f.invoicedTotal));
  const purchase = sum(withCosts.map((f) => f.profit.purchaseCostInr));
  const logistics = sum(withCosts.map((f) => f.profit.logisticsInr));
  const estProfit = sum(estimated.map((f) => f.profit.grossProfit));
  const actualProfit = sum(final.map((f) => f.profit.grossProfit));
  const received = sum(live.map((f) => f.received));
  const outstanding = sum(live.map((f) => f.outstanding));
  const setupMissing = [!settings.state_code && "state code", !settings.gstin && "GSTIN", !settings.bank_account_no && "bank account number", !settings.bank_ifsc && "IFSC"].filter(Boolean);

  return (
    <>
      <PageHeader
        title={`Hello${profile?.full_name ? `, ${profile.full_name.split(" ")[0]}` : ""}`}
        description="All time, on order dates. Date filters and charts arrive in Milestone 5."
        actions={<Link href="/orders/new" className={buttonClass()}>New order</Link>}
      />
      <div className="mb-4 space-y-2">
        {denied && <Alert tone="red">That page is for the owner only.</Alert>}
        {profile?.role === "owner" && setupMissing.length > 0 && (
          <Alert>
            Settings still need: {setupMissing.join(", ")}. <Link href="/settings" className="font-medium underline">Fill them in</Link> before you create invoices.
          </Alert>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
        <StatCard label="Total orders" value={String(live.length)} sub={`${active.length} active · ${completed.length} completed`} />
        <StatCard label="Sales (ex-GST)" value={formatINR(sales)} sub={noCosts.length ? `${noCosts.length} order${noCosts.length === 1 ? "" : "s"} without costs left out of profit` : undefined} />
        <StatCard label="Invoiced (incl. GST)" value={formatINR(invoiced)} />
        <StatCard label="Purchase spend" value={formatINR(purchase)} />
        <StatCard label="Logistics spend" value={formatINR(logistics)} />
        <StatCard label="Estimated profit" value={formatINR(estProfit)} tone={estProfit.isNegative() ? "red" : "orange"} sub={`${estimated.length} order${estimated.length === 1 ? "" : "s"} not final yet`} />
        <StatCard label="Actual gross profit" value={formatINR(actualProfit)} tone={actualProfit.isNegative() ? "red" : "green"} sub={`${final.length} order${final.length === 1 ? "" : "s"} with final costs`} />
        <StatCard label="Payments received" value={formatINR(received)} tone="green" />
        <StatCard label="Outstanding" value={formatINR(outstanding)} tone={outstanding.gt(0) ? "orange" : "neutral"} />
      </div>

      <Card className="mt-5">
        <CardHeader title="Active orders" action={<Link href="/orders?status=active" className="text-sm text-navy-700 underline">See all</Link>} />
        {active.length === 0 ? (
          <EmptyState title="No active orders" body="Create an order when a client sends you product links." action={<Link href="/orders/new" className={buttonClass()}>New order</Link>} />
        ) : (
          <Table>
            <thead><tr><Th>Order</Th><Th className="hidden sm:table-cell">Client</Th><Th>Status</Th><Th className="text-right">Profit</Th></tr></thead>
            <tbody>
              {active.slice(0, 8).map((f) => {
                const o = orders.find((x) => x.id === f.order.id)!;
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
    </>
  );
}
