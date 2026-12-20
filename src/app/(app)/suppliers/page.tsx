import Link from "next/link";
import { Plus } from "lucide-react";
import { Money } from "@/components/money";
import { Badge, buttonClass, Card, EmptyState, PageHeader, Table, Td, Th } from "@/components/ui";
import { convertPurchase } from "@/lib/finance/currency";
import { d } from "@/lib/finance/money";
import { createClient } from "@/lib/supabase/server";
import type { Purchase, Supplier } from "@/lib/types";
import { marketplaceLabel } from "@/lib/utils";

export const metadata = { title: "Suppliers" };

export default async function SuppliersPage({ searchParams }: { searchParams: Promise<{ archived?: string }> }) {
  const { archived } = await searchParams;
  const supabase = await createClient();
  let q = supabase.from("suppliers").select("*").order("name");
  if (!archived) q = q.is("archived_at", null);
  const [{ data }, { data: purch }] = await Promise.all([q, supabase.from("purchases").select("supplier_id, quantity, unit_price, currency, exchange_rate, amount_inr_actual, status")]);
  const suppliers = (data ?? []) as Supplier[];
  const spend = new Map<string, ReturnType<typeof d>>();
  ((purch ?? []) as Purchase[]).forEach((p) => {
    if (!p.supplier_id || p.status === "cancelled") return;
    const c = convertPurchase({ quantity: p.quantity, unitPrice: p.unit_price, currency: p.currency, exchangeRate: p.exchange_rate, actualInr: p.amount_inr_actual });
    spend.set(p.supplier_id, (spend.get(p.supplier_id) ?? d(0)).plus(c.costInr));
  });

  return (
    <>
      <PageHeader
        title="Suppliers"
        actions={<Link href="/suppliers/new" className={buttonClass()}><Plus className="h-4 w-4" /> Add supplier</Link>}
      />
      <form className="mb-4">
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" name="archived" value="1" defaultChecked={Boolean(archived)} /> Show archived
          <button className="text-xs underline">Apply</button>
        </label>
      </form>
      <Card>
        {suppliers.length === 0 ? (
          <EmptyState title="No suppliers yet" body="Add the sellers you buy from on Amazon.com, Alibaba and elsewhere." action={<Link href="/suppliers/new" className={buttonClass()}>Add supplier</Link>} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Supplier</Th>
                <Th>Marketplace</Th>
                <Th className="hidden sm:table-cell">Country</Th>
                <Th className="text-right">Total spend</Th>
              </tr>
            </thead>
            <tbody>
              {suppliers.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50">
                  <Td>
                    <Link href={`/suppliers/${s.id}`} className="font-medium text-navy-800 hover:underline">{s.name}</Link>
                    {s.archived_at && <span className="ml-2 text-xs text-slate-500">archived</span>}
                  </Td>
                  <Td><Badge>{marketplaceLabel(s.marketplace)}</Badge></Td>
                  <Td className="hidden sm:table-cell">{s.country || "—"}</Td>
                  <Td className="text-right"><Money value={spend.get(s.id) ?? 0} /></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
