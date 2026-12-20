"use client";
import Link from "next/link";
import { useActionState, useMemo, useState } from "react";
import { Alert, Button, buttonClass, Card, CardBody, CardHeader, Field, Input, Select, Textarea } from "@/components/ui";
import { allocateByWeight } from "@/lib/finance/allocation";
import { d, formatINR } from "@/lib/finance/money";
import type { ActionState } from "@/lib/forms";
import type { Shipment } from "@/lib/types";
import { cn } from "@/lib/utils";
import { saveShipment } from "./actions";

export interface Candidate {
  order_item_id: string;
  order_id: string;
  order_no: string;
  client: string;
  product_name: string;
  required: string;
  purchased: string;
  shippedElsewhere: string;
  unit_weight_kg: string | null;
}

interface Pick {
  selected: boolean;
  quantity: string;
  unit_weight_kg: string;
}

export function ShipmentForm({
  shipment,
  candidates,
  current,
  today,
}: {
  shipment?: Shipment;
  candidates: Candidate[];
  current?: { order_item_id: string; quantity: string; unit_weight_kg: string | null }[];
  today: string;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(saveShipment.bind(null, shipment?.id ?? null), {});
  const [h, setH] = useState({
    provider: shipment?.provider ?? "",
    total_cost_inr: shipment ? d(shipment.total_cost_inr).toString() : "",
    tracking_no: shipment?.tracking_no ?? "",
    shipment_date: shipment?.shipment_date ?? today,
    expected_arrival_date: shipment?.expected_arrival_date ?? "",
    actual_arrival_date: shipment?.actual_arrival_date ?? "",
    status: shipment?.status && shipment.status !== "finalised" ? shipment.status : "draft",
    notes: shipment?.notes ?? "",
  });
  const [picks, setPicks] = useState<Record<string, Pick>>(() => {
    const m: Record<string, Pick> = {};
    for (const c of candidates) {
      const cur = current?.find((x) => x.order_item_id === c.order_item_id);
      const left = d(c.required).minus(c.shippedElsewhere);
      m[c.order_item_id] = {
        selected: Boolean(cur),
        quantity: cur ? d(cur.quantity).toString() : (left.gt(0) ? left : d(c.required)).toString(),
        unit_weight_kg: cur?.unit_weight_kg ? d(cur.unit_weight_kg).toString() : c.unit_weight_kg ? d(c.unit_weight_kg).toString() : "",
      };
    }
    return m;
  });
  const set = (id: string, patch: Partial<Pick>) => setPicks((p) => ({ ...p, [id]: { ...p[id], ...patch } }));

  const chosen = candidates.filter((c) => picks[c.order_item_id]?.selected);
  const preview = useMemo(() => {
    if (!chosen.length) return null;
    const cost = h.total_cost_inr && Number.isFinite(Number(h.total_cost_inr)) ? h.total_cost_inr : "0";
    return allocateByWeight(
      cost,
      chosen.map((c) => ({ id: c.order_item_id, quantity: picks[c.order_item_id].quantity || "0", unitWeightKg: picks[c.order_item_id].unit_weight_kg || null })),
    );
  }, [chosen, picks, h.total_cost_inr]);

  const payload = JSON.stringify({
    ...h,
    items: chosen.map((c) => ({ order_item_id: c.order_item_id, quantity: picks[c.order_item_id].quantity, unit_weight_kg: picks[c.order_item_id].unit_weight_kg || null })),
  });

  // group candidates by order
  const groups = candidates.reduce<Record<string, Candidate[]>>((g, c) => ((g[c.order_no] ??= []).push(c), g), {});

  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="payload" value={payload} />
      {state.error && <Alert tone="red">{state.error}</Alert>}
      <Card>
        <CardHeader title="Shipment" description="One combined shipping + customs bill from your logistics company." />
        <CardBody className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Logistics company" required className="sm:col-span-2">
            <Input value={h.provider} onChange={(e) => setH({ ...h, provider: e.target.value })} required />
          </Field>
          <Field label="Total shipping + customs (₹)" hint="0 if the bill hasn't come yet. You can change it until you finalise.">
            <Input inputMode="decimal" value={h.total_cost_inr} onChange={(e) => setH({ ...h, total_cost_inr: e.target.value })} />
          </Field>
          <Field label="Tracking number">
            <Input value={h.tracking_no} onChange={(e) => setH({ ...h, tracking_no: e.target.value })} />
          </Field>
          <Field label="Shipment date"><Input type="date" value={h.shipment_date} onChange={(e) => setH({ ...h, shipment_date: e.target.value })} /></Field>
          <Field label="Expected arrival"><Input type="date" value={h.expected_arrival_date} onChange={(e) => setH({ ...h, expected_arrival_date: e.target.value })} /></Field>
          <Field label="Actual arrival"><Input type="date" value={h.actual_arrival_date} onChange={(e) => setH({ ...h, actual_arrival_date: e.target.value })} /></Field>
          <Field label="Status">
            <Select value={h.status} onChange={(e) => setH({ ...h, status: e.target.value as typeof h.status })}>
              <option value="draft">Planning</option>
              <option value="in_transit">In transit</option>
              <option value="arrived">Arrived</option>
            </Select>
          </Field>
          <Field label="Notes" className="sm:col-span-2 lg:col-span-4"><Textarea value={h.notes} onChange={(e) => setH({ ...h, notes: e.target.value })} rows={2} /></Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="What's in this shipment" description="Tick each product and check its quantity and weight. Products from different orders can share a shipment." />
        {candidates.length === 0 ? (
          <CardBody><p className="text-sm text-slate-500">No open orders with products to ship.</p></CardBody>
        ) : (
          <div className="divide-y divide-slate-100">
            {Object.entries(groups).map(([orderNo, items]) => (
              <div key={orderNo} className="px-4 py-3 sm:px-5">
                <p className="mb-2 text-xs font-medium text-slate-500">{orderNo} · {items[0].client}</p>
                <div className="space-y-2">
                  {items.map((c) => {
                    const pk = picks[c.order_item_id];
                    const line = preview?.ok ? preview.lines.find((l) => l.id === c.order_item_id) : undefined;
                    return (
                      <div key={c.order_item_id} className={cn("grid items-center gap-2 rounded-lg border p-2 text-sm sm:grid-cols-[auto_1fr_90px_110px_120px]", pk.selected ? "border-navy-200 bg-navy-50/40" : "border-slate-200")}>
                        <input type="checkbox" aria-label={`Include ${c.product_name}`} checked={pk.selected} onChange={(e) => set(c.order_item_id, { selected: e.target.checked })} className="h-4 w-4" />
                        <div>
                          <p className="font-medium text-slate-900">{c.product_name}</p>
                          <p className="text-xs text-slate-500">
                            Ordered {d(c.required).toString()} · bought {d(c.purchased).toString()}
                            {d(c.shippedElsewhere).gt(0) && ` · already in other shipments ${d(c.shippedElsewhere).toString()}`}
                          </p>
                        </div>
                        <label className="text-xs text-slate-500">Qty
                          <Input aria-label={`Quantity of ${c.product_name}`} inputMode="decimal" value={pk.quantity} disabled={!pk.selected} onChange={(e) => set(c.order_item_id, { quantity: e.target.value })} className="h-8 text-sm" />
                        </label>
                        <label className="text-xs text-slate-500">kg per unit
                          <Input aria-label={`Weight of ${c.product_name}`} inputMode="decimal" value={pk.unit_weight_kg} disabled={!pk.selected} onChange={(e) => set(c.order_item_id, { unit_weight_kg: e.target.value })} className={cn("h-8 text-sm", pk.selected && !pk.unit_weight_kg && "border-amber-400")} />
                        </label>
                        <div className="text-right text-xs">
                          {pk.selected && line ? (
                            <>
                              <p className="font-medium tabular-nums text-slate-900">{formatINR(line.allocatedInr)}</p>
                              <p className="text-slate-500">{line.share.times(100).toFixed(1)}% · {line.totalWeightKg.toString()} kg</p>
                            </>
                          ) : pk.selected ? <p className="text-amber-700">needs weight</p> : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
        {preview && (
          <CardBody className="border-t border-slate-100 text-sm">
            {preview.ok ? (
              <p>Total weight <b>{preview.totalWeightKg.toString()} kg</b> · split of <b>{formatINR(preview.totalCostInr)}</b> adds up exactly (rounding goes to the last product).</p>
            ) : preview.error === "MISSING_WEIGHT" ? (
              <Alert>Fill in the weight of every ticked product to see the cost split. You can save without it, but you can&apos;t finalise the cost.</Alert>
            ) : (
              <Alert>Check the quantities: each must be more than 0.</Alert>
            )}
          </CardBody>
        )}
      </Card>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Link href={shipment ? `/logistics/${shipment.id}` : "/logistics"} className={buttonClass("secondary")}>Cancel</Link>
        <Button disabled={pending || chosen.length === 0}>{pending ? "Saving…" : shipment ? "Save shipment" : "Create shipment"}</Button>
      </div>
    </form>
  );
}
