import Link from "next/link";
import { Card, EmptyState, Input, PageHeader, Table, Td, Th } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { loadProductSummaries } from "@/lib/data/products";
import { formatINR } from "@/lib/finance/money";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/utils";

export const metadata = { title: "Products" };

export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ q?: string; hidden?: string }> }) {
  await requireMember();
  const { q = "", hidden } = await searchParams;
  const all = await loadProductSummaries(await createClient());
  const needle = q.trim().toLowerCase();
  const list = all
    .filter((p) => (hidden ? !!p.archived_at : !p.archived_at))
    .filter((p) => !needle || p.name.toLowerCase().includes(needle) || (p.hsn_code ?? "").includes(needle))
    .sort((a, b) => (b.lastSoldOn ?? "").localeCompare(a.lastSoldOn ?? "") || a.name.localeCompare(b.name));
  const hiddenCount = all.filter((p) => p.archived_at).length;

  return (
    <>
      <PageHeader title="Products" description="Every product you've sold, with its price and cost history. Products are added here automatically when you save an order." />
      <form className="mb-4 flex gap-2">
        <Input name="q" defaultValue={q} placeholder="Search by name or HSN" aria-label="Search products" className="sm:max-w-sm" />
        {hidden && <input type="hidden" name="hidden" value="1" />}
      </form>
      <Card>
        {list.length === 0 ? (
          <EmptyState title={needle ? "No products match" : "No products yet"} body={needle ? "Try another word." : "Products appear here when you save an order."} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Product</Th>
                <Th className="hidden md:table-cell">HSN</Th>
                <Th className="text-right">Sold</Th>
                <Th className="text-right">Last price</Th>
                <Th className="hidden text-right lg:table-cell">Last cost / unit</Th>
                <Th className="hidden sm:table-cell">Last sold</Th>
              </tr>
            </thead>
            <tbody>
              {list.map((p) => (
                <tr key={p.id}>
                  <Td className="max-w-md">
                    <Link href={`/products/${p.id}`} className="line-clamp-2 font-medium text-navy-800 hover:underline">{p.name}</Link>
                    {p.lastSupplier && <div className="text-xs text-slate-500">from {p.lastSupplier}</div>}
                  </Td>
                  <Td className="hidden md:table-cell">{p.hsn_code || <span className="text-orange-700">missing</span>}</Td>
                  <Td className="text-right tabular-nums">{p.qtySold.toString()}<div className="text-xs text-slate-500">{p.orders} order{p.orders === 1 ? "" : "s"}</div></Td>
                  <Td className="text-right tabular-nums">{p.lastPrice ? formatINR(p.lastPrice) : "—"}</Td>
                  <Td className="hidden text-right tabular-nums lg:table-cell">{p.lastPurchaseUnitInr ? formatINR(p.lastPurchaseUnitInr) : <span className="text-slate-400">not entered</span>}</Td>
                  <Td className="hidden whitespace-nowrap sm:table-cell">{formatDate(p.lastSoldOn)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      <p className="mt-3 text-xs">
        {hidden ? (
          <Link href="/products" className="text-navy-700 underline">Back to the catalogue</Link>
        ) : hiddenCount > 0 ? (
          <Link href="/products?hidden=1" className="text-navy-700 underline">{hiddenCount} hidden product{hiddenCount === 1 ? "" : "s"}</Link>
        ) : null}
      </p>
    </>
  );
}
