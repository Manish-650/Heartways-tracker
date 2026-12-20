import Link from "next/link";
import { Plus } from "lucide-react";
import { Money } from "@/components/money";
import { Badge, buttonClass, Card, EmptyState, PageHeader, StatCard, Table, Td, Th } from "@/components/ui";
import { d, formatINR, sum } from "@/lib/finance/money";
import { createClient } from "@/lib/supabase/server";
import type { Shipment } from "@/lib/types";
import { SHIPMENT_STATUS } from "./status";
import { formatDate } from "@/lib/utils";

export const metadata = { title: "Logistics" };


export default async function LogisticsPage() {
  const supabase = await createClient();
  const { data } = await supabase.from("shipments").select("*, shipment_items(quantity, unit_weight_kg)").order("created_at", { ascending: false });
  const rows = (data ?? []) as (Shipment & { shipment_items: { quantity: string; unit_weight_kg: string | null }[] })[];
  const total = sum(rows.map((r) => r.total_cost_inr));
  const open = rows.filter((r) => r.status !== "finalised");
  return (
    <>
      <PageHeader title="Logistics" description="Shipping + customs bills, split across products by weight." actions={<Link href="/logistics/new" className={buttonClass()}><Plus className="h-4 w-4" /> New shipment</Link>} />
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3">
        <StatCard label="Logistics spend" value={formatINR(total)} />
        <StatCard label="Shipments" value={String(rows.length)} />
        <StatCard label="Cost not finalised" value={String(open.length)} tone={open.length ? "orange" : "neutral"} sub="profit stays “estimated” until finalised" />
      </div>
      <Card>
        {rows.length === 0 ? (
          <EmptyState title="No shipments yet" body="When your logistics company ships products for one or more orders, record it here." action={<Link href="/logistics/new" className={buttonClass()}>New shipment</Link>} />
        ) : (
          <Table>
            <thead><tr><Th>Shipment</Th><Th className="hidden md:table-cell">Company</Th><Th>Status</Th><Th className="hidden sm:table-cell text-right">Weight</Th><Th className="text-right">Cost</Th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const missing = r.shipment_items.some((i) => !i.unit_weight_kg);
                const kg = sum(r.shipment_items.map((i) => (i.unit_weight_kg ? d(i.quantity).times(i.unit_weight_kg) : 0)));
                const [label, tone] = SHIPMENT_STATUS[r.status];
                return (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <Td>
                      <Link href={`/logistics/${r.id}`} className="font-medium text-navy-800 hover:underline">{r.shipment_no}</Link>
                      <div className="text-xs text-slate-500">{formatDate(r.shipment_date)} · {r.shipment_items.length} product{r.shipment_items.length === 1 ? "" : "s"}</div>
                    </Td>
                    <Td className="hidden md:table-cell">{r.provider}{r.tracking_no && <div className="text-xs text-slate-500">{r.tracking_no}</div>}</Td>
                    <Td><Badge tone={tone}>{label}</Badge>{missing && <div className="mt-1 text-[11px] text-amber-700">weight missing</div>}</Td>
                    <Td className="hidden sm:table-cell text-right tabular-nums">{kg.toString()} kg</Td>
                    <Td className="text-right"><Money value={r.total_cost_inr} /></Td>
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
