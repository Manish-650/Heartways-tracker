import Link from "next/link";
import { Plus } from "lucide-react";
import { Money } from "@/components/money";
import { OrderProgress, OrderStatusBadge } from "@/components/status";
import { buttonClass, Card, EmptyState, PageHeader, Select, Table, Td, Th } from "@/components/ui";
import { loadOrderFinancials } from "@/lib/data/financials";
import { ORDER_STATUS_LABEL, ORDER_STATUSES } from "@/lib/finance/status";
import { createClient } from "@/lib/supabase/server";
import type { Order } from "@/lib/types";
import { formatDate } from "@/lib/utils";

export const metadata = { title: "Client orders" };

export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ status?: string; client?: string; q?: string }> }) {
  const { status = "", client = "", q = "" } = await searchParams;
  const supabase = await createClient();
  let query = supabase.from("orders").select("*, client:clients(company_name)").order("order_date", { ascending: false }).order("created_at", { ascending: false });
  if (status === "active") query = query.not("status", "in", "(completed,cancelled)");
  else if (status) query = query.eq("status", status);
  if (client) query = query.eq("client_id", client);
  if (q) query = query.ilike("order_no", `%${q.replace(/[%,()]/g, "")}%`);
  const [{ data }, { data: clients }] = await Promise.all([query.limit(200), supabase.from("clients").select("id, company_name").order("company_name")]);
  const orders = (data ?? []) as (Order & { client: { company_name: string } })[];
  const fin = await loadOrderFinancials(supabase, orders);
  const byId = new Map(fin.map((f) => [f.order.id, f]));

  return (
    <>
      <PageHeader title="Client orders" actions={<Link href="/orders/new" className={buttonClass()}><Plus className="h-4 w-4" /> New order</Link>} />
      <form className="mb-4 grid gap-2 sm:flex sm:flex-wrap">
        <input name="q" defaultValue={q} placeholder="Order number" className="h-10 rounded-lg border border-slate-300 px-3 text-sm sm:w-44" />
        <Select name="status" defaultValue={status} className="sm:w-52">
          <option value="">All statuses</option>
          <option value="active">Active (not completed)</option>
          {ORDER_STATUSES.map((s) => <option key={s} value={s}>{ORDER_STATUS_LABEL[s]}</option>)}
        </Select>
        <Select name="client" defaultValue={client} className="sm:w-56">
          <option value="">All clients</option>
          {(clients ?? []).map((c) => <option key={c.id} value={c.id}>{c.company_name}</option>)}
        </Select>
        <button className={buttonClass("secondary")}>Filter</button>
      </form>
      <Card>
        {orders.length === 0 ? (
          <EmptyState title="No orders found" action={<Link href="/orders/new" className={buttonClass()}>Create an order</Link>} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Order</Th>
                <Th className="hidden md:table-cell">Client</Th>
                <Th>Status</Th>
                <Th className="hidden sm:table-cell text-right">Sales (ex-GST)</Th>
                <Th className="text-right">Profit</Th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => {
                const f = byId.get(o.id)!;
                return (
                  <tr key={o.id} className="hover:bg-slate-50">
                    <Td>
                      <Link href={`/orders/${o.id}`} className="font-medium text-navy-800 hover:underline">{o.order_no}</Link>
                      <div className="text-xs text-slate-500">{formatDate(o.order_date)} · {f.items.length} product{f.items.length === 1 ? "" : "s"}</div>
                      <div className="text-xs text-slate-500 md:hidden">{o.client?.company_name}</div>
                    </Td>
                    <Td className="hidden md:table-cell">{o.client?.company_name}</Td>
                    <Td className="min-w-[140px]">
                      <OrderStatusBadge status={o.status} />
                      <div className="mt-1.5"><OrderProgress status={o.status} /></div>
                    </Td>
                    <Td className="hidden sm:table-cell text-right"><Money value={f.profit.sellingValue} /></Td>
                    <Td className="text-right">
                      <Money value={f.profit.grossProfit} profit />
                      {f.profit.basis === "estimated" && <div className="text-[11px] text-amber-700">estimated</div>}
                    </Td>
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
