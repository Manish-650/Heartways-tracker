import Link from "next/link";
import { Plus } from "lucide-react";
import { Badge, buttonClass, Card, EmptyState, PageHeader, Table, Td, Th } from "@/components/ui";
import { createClient } from "@/lib/supabase/server";
import type { Client } from "@/lib/types";

export const metadata = { title: "Clients" };

export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ q?: string; archived?: string }> }) {
  const { q = "", archived } = await searchParams;
  const supabase = await createClient();
  let query = supabase.from("clients").select("*").order("company_name");
  if (!archived) query = query.is("archived_at", null);
  if (q) query = query.or(`company_name.ilike.%${q.replace(/[%,()]/g, "")}%,city.ilike.%${q.replace(/[%,()]/g, "")}%,gstin.ilike.%${q.replace(/[%,()]/g, "")}%`);
  const { data } = await query;
  const clients = (data ?? []) as Client[];
  const { data: counts } = await supabase.from("orders").select("client_id");
  const orderCount = new Map<string, number>();
  (counts ?? []).forEach((o) => orderCount.set(o.client_id, (orderCount.get(o.client_id) ?? 0) + 1));

  return (
    <>
      <PageHeader
        title="Clients"
        description="Every order belongs to a client. Each client has its own invoice series."
        actions={
          <Link href="/clients/new" className={buttonClass()}>
            <Plus className="h-4 w-4" /> Add client
          </Link>
        }
      />
      <form className="mb-4 flex gap-2">
        <input name="q" defaultValue={q} placeholder="Search name, city or GSTIN" className="h-10 w-full max-w-sm rounded-lg border border-slate-300 px-3 text-sm" />
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" name="archived" value="1" defaultChecked={Boolean(archived)} /> Show archived
        </label>
      </form>
      <Card>
        {clients.length === 0 ? (
          <EmptyState title="No clients found" action={<Link href="/clients/new" className={buttonClass()}>Add client</Link>} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Client</Th>
                <Th className="hidden sm:table-cell">City</Th>
                <Th className="hidden md:table-cell">GSTIN</Th>
                <Th>Series</Th>
                <Th className="text-right">Orders</Th>
              </tr>
            </thead>
            <tbody>
              {clients.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50">
                  <Td>
                    <Link href={`/clients/${c.id}`} className="font-medium text-navy-800 hover:underline">
                      {c.company_name}
                    </Link>
                    <div className="text-xs text-slate-500">{c.code}{c.archived_at && " · archived"}</div>
                  </Td>
                  <Td className="hidden sm:table-cell">{c.city || "—"}</Td>
                  <Td className="hidden font-mono text-xs md:table-cell">{c.gstin || "—"}</Td>
                  <Td><Badge tone="navy">{c.invoice_series}</Badge></Td>
                  <Td className="text-right tabular-nums">{orderCount.get(c.id) ?? 0}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
