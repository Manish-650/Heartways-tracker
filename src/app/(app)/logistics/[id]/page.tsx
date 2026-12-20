import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil } from "lucide-react";
import { Money } from "@/components/money";
import { Alert, Badge, buttonClass, Card, CardBody, CardHeader, PageHeader, Table, Td, Th } from "@/components/ui";
import { getProfile } from "@/lib/auth";
import { loadCandidates } from "@/lib/data/shipments";
import { allocateByWeight } from "@/lib/finance/allocation";
import { d, formatINR } from "@/lib/finance/money";
import { createClient } from "@/lib/supabase/server";
import type { Shipment, ShipmentItem } from "@/lib/types";
import { formatDate, todayISO } from "@/lib/utils";
import { ShipmentForm } from "../shipment-form";
import { SHIPMENT_STATUS } from "../status";
import { ShipmentActions } from "./shipment-actions";

type Line = ShipmentItem & { order_item: { product_name: string; order_id: string; order: { order_no: string } } };

export default async function ShipmentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string }> }) {
  const { id } = await params;
  const { edit } = await searchParams;
  const supabase = await createClient();
  const [{ data }, { data: linesData }, profile] = await Promise.all([
    supabase.from("shipments").select("*").eq("id", id).maybeSingle(),
    supabase.from("shipment_items").select("*, order_item:order_items(product_name, order_id, order:orders(order_no))").eq("shipment_id", id),
    getProfile(),
  ]);
  if (!data) notFound();
  const s = data as Shipment;
  const lines = (linesData ?? []) as Line[];

  if (edit && s.status !== "finalised") {
    const candidates = await loadCandidates(supabase, id);
    return (
      <div className="mx-auto max-w-5xl">
        <PageHeader title={`Edit ${s.shipment_no}`} />
        <ShipmentForm shipment={s} candidates={candidates} current={lines.map((l) => ({ order_item_id: l.order_item_id, quantity: l.quantity, unit_weight_kg: l.unit_weight_kg }))} today={todayISO()} />
      </div>
    );
  }

  const finalised = s.status === "finalised";
  const live = allocateByWeight(s.total_cost_inr, lines.map((l) => ({ id: l.order_item_id, quantity: l.quantity, unitWeightKg: l.unit_weight_kg })));
  const alloc = (itemId: string) => {
    if (finalised) return d(lines.find((l) => l.order_item_id === itemId)?.allocated_cost_inr);
    return live.ok ? live.lines.find((x) => x.id === itemId)?.allocatedInr ?? null : null;
  };
  const [label, tone] = SHIPMENT_STATUS[s.status];

  return (
    <>
      <PageHeader
        title={s.shipment_no}
        description={`${s.provider}${s.tracking_no ? ` · Tracking ${s.tracking_no}` : ""}`}
        actions={!finalised && <Link href={`/logistics/${s.id}?edit=1`} className={buttonClass("secondary")}><Pencil className="h-4 w-4" /> Edit</Link>}
      />
      <div className="mb-5 grid items-start gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardBody className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
            <div><p className="text-xs text-slate-500">Status</p><Badge tone={tone}>{label}</Badge></div>
            <div><p className="text-xs text-slate-500">Shipping + customs</p><p className="font-semibold tabular-nums">{formatINR(s.total_cost_inr)}</p></div>
            <div><p className="text-xs text-slate-500">Shipped</p><p>{formatDate(s.shipment_date)}</p></div>
            <div><p className="text-xs text-slate-500">Arrival</p><p>{s.actual_arrival_date ? formatDate(s.actual_arrival_date) : `exp. ${formatDate(s.expected_arrival_date)}`}</p></div>
            {s.delivered_at && <div className="col-span-2"><p className="text-xs text-slate-500">Delivered to client</p><p>{formatDate(s.delivered_at)}</p></div>}
            {s.notes && <p className="col-span-2 whitespace-pre-line text-slate-600 sm:col-span-4">{s.notes}</p>}
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <ShipmentActions id={s.id} status={s.status} isOwner={profile?.role === "owner"} delivered={Boolean(s.delivered_at)} canFinalise={live.ok} />
            {!finalised && !live.ok && <div className="mt-3"><Alert>Every product needs a weight per unit before the cost can be finalised. Use Edit.</Alert></div>}
          </CardBody>
        </Card>
      </div>
      <Card>
        <CardHeader title="Cost split by weight" description={finalised ? "Locked when the cost was finalised." : "Preview: recalculated until you finalise."} />
        <Table>
          <thead><tr><Th>Product</Th><Th className="text-right">Qty</Th><Th className="text-right">kg / unit</Th><Th className="text-right">Weight</Th><Th className="text-right">Share</Th><Th className="text-right">Logistics</Th><Th className="text-right">Per unit</Th></tr></thead>
          <tbody>
            {lines.map((l) => {
              const a = alloc(l.order_item_id);
              const w = l.unit_weight_kg ? d(l.quantity).times(l.unit_weight_kg) : null;
              const share = live.ok ? live.lines.find((x) => x.id === l.order_item_id)?.share : null;
              return (
                <tr key={l.order_item_id}>
                  <Td>
                    <p className="font-medium text-slate-900">{l.order_item.product_name}</p>
                    <Link href={`/orders/${l.order_item.order_id}`} className="text-xs text-navy-700 underline">{l.order_item.order.order_no}</Link>
                  </Td>
                  <Td className="text-right tabular-nums">{d(l.quantity).toString()}</Td>
                  <Td className="text-right tabular-nums">{l.unit_weight_kg ? d(l.unit_weight_kg).toString() : <Badge tone="orange">Missing</Badge>}</Td>
                  <Td className="text-right tabular-nums">{w ? `${w.toString()} kg` : "—"}</Td>
                  <Td className="text-right tabular-nums">{share ? `${share.times(100).toFixed(1)}%` : "—"}</Td>
                  <Td className="text-right">{a ? <Money value={a} /> : "—"}</Td>
                  <Td className="text-right">{a ? <Money value={a.div(d(l.quantity))} /> : "—"}</Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
        {live.ok && (
          <CardBody className="border-t border-slate-100 text-sm text-slate-600">
            Total {live.totalWeightKg.toString()} kg · {formatINR(live.totalCostInr)} split exactly across {lines.length} product{lines.length === 1 ? "" : "s"}.
          </CardBody>
        )}
      </Card>
    </>
  );
}
