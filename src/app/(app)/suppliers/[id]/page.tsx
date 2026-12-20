import Link from "next/link";
import { notFound } from "next/navigation";
import { Money } from "@/components/money";
import { Badge, Card, CardBody, CardHeader, EmptyState, PageHeader, StatCard, Table, Td, Th } from "@/components/ui";
import { convertPurchase } from "@/lib/finance/currency";
import { formatINR, formatUSD, sum } from "@/lib/finance/money";
import { createClient } from "@/lib/supabase/server";
import type { Purchase, Supplier } from "@/lib/types";
import { formatDate, marketplaceLabel } from "@/lib/utils";
import { SupplierForm } from "../supplier-form";
import { SupplierArchive } from "./supplier-archive";

export default async function SupplierPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string }> }) {
  const { id } = await params;
  const { edit } = await searchParams;
  const supabase = await createClient();
  const { data } = await supabase.from("suppliers").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  const s = data as Supplier;
  if (edit) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader title={`Edit ${s.name}`} />
        <SupplierForm supplier={s} />
      </div>
    );
  }
  const { data: pd } = await supabase
    .from("purchases")
    .select("*, order_item:order_items(product_name, order:orders(id, order_no))")
    .eq("supplier_id", id)
    .order("purchase_date", { ascending: false });
  const purchases = (pd ?? []) as (Purchase & { order_item: { product_name: string; order: { id: string; order_no: string } } })[];
  const active = purchases.filter((p) => p.status !== "cancelled");
  const costs = active.map((p) => convertPurchase({ quantity: p.quantity, unitPrice: p.unit_price, currency: p.currency, exchangeRate: p.exchange_rate, actualInr: p.amount_inr_actual }).costInr);
  const total = sum(costs);

  return (
    <>
      <PageHeader
        title={s.name}
        description={marketplaceLabel(s.marketplace) + (s.country ? ` · ${s.country}` : "")}
        actions={<><SupplierArchive id={s.id} archived={Boolean(s.archived_at)} /><Link href={`/suppliers/${s.id}?edit=1`} className="inline-flex h-10 items-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium">Edit</Link></>}
      />
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <StatCard label="Total spend" value={formatINR(total)} />
        <StatCard label="Purchase entries" value={String(active.length)} />
        <StatCard label="Units bought" value={sum(active.map((p) => p.quantity)).toString()} />
      </div>
      <div className="grid gap-5 lg:grid-cols-3">
        <Card>
          <CardHeader title="Contact" />
          <CardBody className="space-y-2 text-sm">
            <p><span className="text-slate-500">Contact: </span>{s.contact_name || "—"}</p>
            <p><span className="text-slate-500">Phone: </span>{s.phone || "—"}</p>
            <p><span className="text-slate-500">Email: </span>{s.email || "—"}</p>
            <p className="break-all"><span className="text-slate-500">Website: </span>{s.website ? <a href={s.website} target="_blank" rel="noreferrer" className="text-navy-700 underline">{s.website}</a> : "—"}</p>
            {s.notes && <p className="whitespace-pre-line text-slate-700">{s.notes}</p>}
          </CardBody>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="Purchase history" />
          {purchases.length === 0 ? (
            <EmptyState title="No purchases recorded with this supplier yet" />
          ) : (
            <Table>
              <thead><tr><Th>Date</Th><Th>Product</Th><Th className="text-right">Qty</Th><Th className="text-right">Unit price</Th><Th className="text-right">INR cost</Th></tr></thead>
              <tbody>
                {purchases.map((p) => {
                  const c = convertPurchase({ quantity: p.quantity, unitPrice: p.unit_price, currency: p.currency, exchangeRate: p.exchange_rate, actualInr: p.amount_inr_actual });
                  return (
                    <tr key={p.id} className={p.status === "cancelled" ? "opacity-50" : ""}>
                      <Td>{formatDate(p.purchase_date)}</Td>
                      <Td>
                        {p.order_item?.product_name}
                        <div className="text-xs"><Link className="text-navy-700 underline" href={`/orders/${p.order_item?.order?.id}`}>{p.order_item?.order?.order_no}</Link>{p.status === "cancelled" && <Badge tone="red" className="ml-1">Cancelled</Badge>}</div>
                      </Td>
                      <Td className="text-right tabular-nums">{p.quantity}</Td>
                      <Td className="text-right tabular-nums">{p.currency === "USD" ? `${formatUSD(p.unit_price)} @ ${p.exchange_rate}` : formatINR(p.unit_price)}</Td>
                      <Td className="text-right"><Money value={c.costInr} /></Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )}
        </Card>
      </div>
    </>
  );
}
