import Link from "next/link";
import { Money } from "@/components/money";
import { Badge, buttonClass, Card, CardHeader, EmptyState, PageHeader, Select, StatCard, Table, Td, Th } from "@/components/ui";
import { convertPurchase } from "@/lib/finance/currency";
import { d, formatINR, formatUSD, sum } from "@/lib/finance/money";
import { createClient } from "@/lib/supabase/server";
import type { Purchase } from "@/lib/types";
import { formatDate, marketplaceLabel } from "@/lib/utils";

export const metadata = { title: "Purchase tracker" };

type Row = Purchase & { order_item: { product_name: string; order_id: string; order: { order_no: string } } };

export default async function PurchasesPage({ searchParams }: { searchParams: Promise<{ status?: string; currency?: string; supplier?: string; from?: string; to?: string }> }) {
  const sp = await searchParams;
  const supabase = await createClient();

  let q = supabase.from("purchases").select("*, order_item:order_items(product_name, order_id, order:orders(order_no))").order("purchase_date", { ascending: false }).limit(500);
  if (sp.status) q = q.eq("status", sp.status);
  if (sp.currency) q = q.eq("currency", sp.currency);
  if (sp.supplier) q = q.eq("supplier_id", sp.supplier);
  if (sp.from) q = q.gte("purchase_date", sp.from);
  if (sp.to) q = q.lte("purchase_date", sp.to);

  const [{ data }, { data: suppliers }, { data: openOrders }] = await Promise.all([
    q,
    supabase.from("suppliers").select("id, name").order("name"),
    supabase.from("orders").select("id, order_no, client:clients(company_name)").not("status", "in", "(completed,cancelled)"),
  ]);
  const rows = (data ?? []) as Row[];
  const active = rows.filter((r) => r.status !== "cancelled");
  const cost = (r: Row) => convertPurchase({ quantity: r.quantity, unitPrice: r.unit_price, currency: r.currency, exchangeRate: r.exchange_rate, actualInr: r.amount_inr_actual }).costInr;
  const totalInr = sum(active.map(cost));
  const usdRows = active.filter((r) => r.currency === "USD");

  // Products in open orders that still need buying
  const orderIds = (openOrders ?? []).map((o) => o.id);
  const { data: openItems } = orderIds.length
    ? await supabase.from("order_items").select("id, order_id, product_name, quantity").in("order_id", orderIds)
    : { data: [] as { id: string; order_id: string; product_name: string; quantity: string }[] };
  const itemIds = (openItems ?? []).map((i) => i.id);
  const { data: boughtRows } = itemIds.length
    ? await supabase.from("purchases").select("order_item_id, quantity, status").in("order_item_id", itemIds)
    : { data: [] as { order_item_id: string; quantity: string; status: string }[] };
  const toBuy = (openItems ?? [])
    .map((i) => {
      const bought = sum((boughtRows ?? []).filter((b) => b.order_item_id === i.id && b.status !== "cancelled").map((b) => b.quantity));
      const o = (openOrders ?? []).find((x) => x.id === i.order_id) as unknown as { order_no: string; client: { company_name: string } };
      return { ...i, bought, remaining: d(i.quantity).minus(bought), order: o };
    })
    .filter((i) => i.remaining.gt(0));

  return (
    <>
      <PageHeader title="Purchase tracker" description="Every purchase made for client orders. Costs are in rupees at each purchase's own locked rate." />
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Purchase spend (shown)" value={formatINR(totalInr)} />
        <StatCard label="Entries" value={String(active.length)} sub={rows.length !== active.length ? `${rows.length - active.length} cancelled` : undefined} />
        <StatCard label="Bought in USD" value={formatUSD(sum(usdRows.map((r) => d(r.quantity).times(r.unit_price))))} sub={formatINR(sum(usdRows.map(cost)))} />
        <StatCard label="Still to buy" value={String(toBuy.length)} sub="products in open orders" tone={toBuy.length ? "orange" : "neutral"} />
      </div>

      <Card className="mb-5">
        <CardHeader title="Still to buy" description="Products in open orders that aren't fully purchased yet." />
        {toBuy.length === 0 ? (
          <EmptyState title="Nothing waiting" body="Every product in your open orders is fully purchased." />
        ) : (
          <Table>
            <thead><tr><Th>Product</Th><Th className="hidden sm:table-cell">Order</Th><Th className="text-right">Bought</Th><Th></Th></tr></thead>
            <tbody>
              {toBuy.map((i) => (
                <tr key={i.id}>
                  <Td><p className="font-medium text-slate-900">{i.product_name}</p><p className="text-xs text-slate-500 sm:hidden">{i.order?.order_no}</p></Td>
                  <Td className="hidden sm:table-cell"><Link href={`/orders/${i.order_id}`} className="text-navy-700 underline">{i.order?.order_no}</Link><div className="text-xs text-slate-500">{i.order?.client?.company_name}</div></Td>
                  <Td className="text-right tabular-nums text-amber-700">{i.bought.toString()} / {d(i.quantity).toString()}</Td>
                  <Td className="text-right"><Link href={`/purchases/new?item=${i.id}`} className={buttonClass("secondary", "sm")}>Record purchase</Link></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <form className="mb-4 grid gap-2 sm:flex sm:flex-wrap sm:items-end">
        <Select name="status" defaultValue={sp.status ?? ""} className="sm:w-40">
          <option value="">All statuses</option><option value="ordered">Ordered</option><option value="received">Received</option><option value="cancelled">Cancelled</option>
        </Select>
        <Select name="currency" defaultValue={sp.currency ?? ""} className="sm:w-32"><option value="">USD + INR</option><option value="USD">USD</option><option value="INR">INR</option></Select>
        <Select name="supplier" defaultValue={sp.supplier ?? ""} className="sm:w-52">
          <option value="">All suppliers</option>
          {(suppliers ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
        <label className="text-xs text-slate-500">From<input type="date" name="from" defaultValue={sp.from} className="ml-1 h-10 rounded-lg border border-slate-300 px-2 text-sm" /></label>
        <label className="text-xs text-slate-500">To<input type="date" name="to" defaultValue={sp.to} className="ml-1 h-10 rounded-lg border border-slate-300 px-2 text-sm" /></label>
        <button className={buttonClass("secondary")}>Filter</button>
      </form>

      <Card>
        <CardHeader title="All purchases" description="Dated by purchase date." />
        {rows.length === 0 ? (
          <EmptyState title="No purchases yet" body="Open an order and use “Record purchase” on a product." />
        ) : (
          <Table>
            <thead><tr><Th>Date</Th><Th>Product</Th><Th className="hidden md:table-cell">Supplier</Th><Th className="text-right">Qty</Th><Th className="hidden sm:table-cell text-right">Unit price</Th><Th className="text-right">INR cost</Th><Th>Status</Th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={r.status === "cancelled" ? "opacity-50" : ""}>
                  <Td className="whitespace-nowrap">{formatDate(r.purchase_date)}</Td>
                  <Td>
                    <Link href={`/purchases/${r.id}`} className="font-medium text-navy-800 hover:underline">{r.order_item?.product_name}</Link>
                    <div className="text-xs text-slate-500">{r.order_item?.order?.order_no}</div>
                  </Td>
                  <Td className="hidden md:table-cell">{r.supplier_name || "—"}<div className="text-xs text-slate-500">{marketplaceLabel(r.marketplace)}</div></Td>
                  <Td className="text-right tabular-nums">{d(r.quantity).toString()}</Td>
                  <Td className="hidden sm:table-cell text-right tabular-nums">{r.currency === "USD" ? <>{formatUSD(r.unit_price)}<div className="text-xs text-slate-500">@ ₹{d(r.exchange_rate).toString()}</div></> : formatINR(r.unit_price)}</Td>
                  <Td className="text-right"><Money value={cost(r)} />{r.amount_inr_actual && <div className="text-[11px] text-slate-500">actual</div>}</Td>
                  <Td><Badge tone={r.status === "received" ? "green" : r.status === "cancelled" ? "red" : "orange"}>{r.status === "ordered" ? "Ordered" : r.status === "received" ? "Received" : "Cancelled"}</Badge></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
