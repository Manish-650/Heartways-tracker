import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, Card, CardBody, CardHeader, EmptyState, PageHeader, StatCard, Table, Td, Th } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { loadProductHistory } from "@/lib/data/products";
import { d, formatINR, formatPct } from "@/lib/finance/money";
import { createClient } from "@/lib/supabase/server";
import { formatDate, marketplaceLabel } from "@/lib/utils";
import { ProductForm } from "./product-form";

export const metadata = { title: "Product" };

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  await requireMember();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const h = await loadProductHistory(await createClient(), id);
  if (!h) notFound();
  const { product: p, sales, purchases, stats } = h;
  const priceRange = stats.minPrice && stats.maxPrice ? (stats.minPrice.eq(stats.maxPrice) ? formatINR(stats.minPrice) : `${formatINR(stats.minPrice)} – ${formatINR(stats.maxPrice)}`) : "—";

  return (
    <>
      <PageHeader
        title={p.name}
        description={[p.hsn_code ? `HSN ${p.hsn_code}` : "No HSN code yet", p.unit_weight_kg ? `${d(p.unit_weight_kg).toString()} kg per unit` : null].filter(Boolean).join(" · ")}
        actions={<Link href="/products" className="text-sm text-navy-700 underline">All products</Link>}
      />
      {p.archived_at && <p className="mb-4"><Badge>Hidden from catalogue</Badge></p>}

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Sold" value={stats.qtySold.toString()} sub={`${stats.orders} order${stats.orders === 1 ? "" : "s"}`} />
        <StatCard label="Sales (ex-GST)" value={formatINR(stats.salesValue)} />
        <StatCard label="Selling price" value={stats.avgPrice ? formatINR(stats.avgPrice) : "—"} sub={`average · range ${priceRange}`} />
        <StatCard label="Purchase cost / unit" value={stats.avgUnitCost ? formatINR(stats.avgUnitCost) : "—"} sub={stats.suppliers.length ? `from ${stats.suppliers.slice(0, 2).join(", ")}${stats.suppliers.length > 2 ? "…" : ""}` : "no purchases entered"} />
      </div>

      <Card className="mb-5">
        <CardHeader title="Sales history" description="Newest first. Landed cost includes purchase and shipping." />
        {sales.length === 0 ? (
          <EmptyState title="Not sold yet" />
        ) : (
          <Table>
            <thead>
              <tr><Th>Order</Th><Th className="hidden sm:table-cell">Client</Th><Th className="text-right">Qty</Th><Th className="text-right">Price</Th><Th className="hidden text-right md:table-cell">Landed / unit</Th><Th className="text-right">Profit / unit</Th></tr>
            </thead>
            <tbody>
              {sales.map((s) => (
                <tr key={`${s.orderId}-${s.unitPrice}-${s.quantity}`}>
                  <Td><Link href={`/orders/${s.orderId}`} className="font-medium text-navy-800 hover:underline">{s.orderNo}</Link><div className="text-xs text-slate-500">{formatDate(s.orderDate)}</div></Td>
                  <Td className="hidden sm:table-cell">{s.client}</Td>
                  <Td className="text-right tabular-nums">{s.quantity.toString()}</Td>
                  <Td className="text-right tabular-nums">{formatINR(s.unitPrice)}</Td>
                  <Td className="hidden text-right tabular-nums md:table-cell">{s.landedPerUnit ? formatINR(s.landedPerUnit) : "—"}</Td>
                  <Td className="text-right tabular-nums">
                    {s.basis === "not_entered" ? (
                      <span className="text-xs text-slate-400">costs not entered</span>
                    ) : s.profitPerUnit ? (
                      <>
                        <span className={s.profitPerUnit.isNegative() ? "text-red-700" : "text-emerald-700"}>{formatINR(s.profitPerUnit)}</span>
                        <div className="text-xs text-slate-500">{formatPct(s.marginPct)}{s.basis === "estimated" ? " · est." : ""}</div>
                      </>
                    ) : "—"}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Card className="mb-5">
        <CardHeader title="Purchase history" description="What you paid suppliers for it, newest first" />
        {purchases.length === 0 ? (
          <EmptyState title="No purchases entered for this product" />
        ) : (
          <Table>
            <thead>
              <tr><Th>Date</Th><Th>Supplier</Th><Th className="text-right">Qty</Th><Th className="text-right">Unit price</Th><Th className="text-right">₹ / unit</Th><Th className="hidden md:table-cell">Order</Th></tr>
            </thead>
            <tbody>
              {purchases.map((b, i) => (
                <tr key={i}>
                  <Td className="whitespace-nowrap">{formatDate(b.date)}</Td>
                  <Td>{b.supplierId ? <Link href={`/suppliers/${b.supplierId}`} className="text-navy-800 hover:underline">{b.supplier}</Link> : b.supplier || "—"}<div className="text-xs text-slate-500">{marketplaceLabel(b.marketplace)}</div></Td>
                  <Td className="text-right tabular-nums">{b.quantity.toString()}</Td>
                  <Td className="text-right tabular-nums">{b.currency} {b.unitPrice.toFixed(2)}{b.currency !== "INR" && <div className="text-xs text-slate-500">@ {b.exchangeRate.toString()}</div>}</Td>
                  <Td className="text-right tabular-nums">{b.unitInr ? formatINR(b.unitInr) : "—"}</Td>
                  <Td className="hidden md:table-cell">{b.orderId ? <Link href={`/orders/${b.orderId}`} className="text-navy-800 hover:underline">{b.orderNo}</Link> : b.orderNo}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Card>
        <CardHeader title="Catalogue details" description="Changes apply to new orders and invoices. Past ones keep what they were saved with." />
        <CardBody>
          <ProductForm product={{ id: p.id, name: p.name, hsn_code: p.hsn_code, uom: p.uom, unit_weight_kg: p.unit_weight_kg ? d(p.unit_weight_kg).toString() : null, url: p.url, notes: p.notes, archived_at: p.archived_at }} />
        </CardBody>
      </Card>
    </>
  );
}
