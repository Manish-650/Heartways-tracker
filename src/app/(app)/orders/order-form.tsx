"use client";
import Link from "next/link";
import { useActionState, useMemo, useState } from "react";
import { ChevronDown, ChevronUp, Plus, Trash2 } from "lucide-react";
import { Alert, Button, buttonClass, Card, CardBody, CardHeader, Field, Input, Select, Textarea } from "@/components/ui";
import { invoiceTotals, taxTypeFor } from "@/lib/finance/gst";
import { d, formatINR, sum } from "@/lib/finance/money";
import type { ActionState } from "@/lib/forms";
import type { Client, Order, OrderItem } from "@/lib/types";
import { cn, MARKETPLACES } from "@/lib/utils";
import { saveOrder } from "./actions";
import { lookupProductAction } from "../purchases/actions";

interface Line {
  key: string;
  id: string | null;
  product_id: string | null;
  product_name: string;
  product_url: string;
  image_url: string;
  description: string;
  marketplace: string;
  hsn_code: string;
  uom: string;
  quantity: string;
  unit_price_inr: string;
  unit_weight_kg: string;
  expected_delivery_date: string;
  notes: string;
  open: boolean;
  lookup?: { busy: boolean; msg?: string; ok?: boolean };
}

export interface CatalogueProduct {
  id: string;
  name: string;
  hsn_code: string;
  uom: string;
  unit_weight_kg: string | null;
  url: string;
  lastPrice: string | null;
}

let counter = 0;
const blank = (): Line => ({
  key: `n${++counter}`,
  id: null,
  product_id: null,
  product_name: "",
  product_url: "",
  image_url: "",
  description: "",
  marketplace: "",
  hsn_code: "",
  uom: "Nos",
  quantity: "1",
  unit_price_inr: "",
  unit_weight_kg: "",
  expected_delivery_date: "",
  notes: "",
  open: true,
});

function fromItem(i: OrderItem): Line {
  return {
    key: i.id,
    id: i.id,
    product_id: i.product_id,
    product_name: i.product_name,
    product_url: i.product_url ?? "",
    image_url: i.image_url ?? "",
    description: i.description ?? "",
    marketplace: i.marketplace ?? "",
    hsn_code: i.hsn_code ?? "",
    uom: i.uom,
    quantity: d(i.quantity).toString(),
    unit_price_inr: d(i.unit_price_inr).toString(),
    unit_weight_kg: i.unit_weight_kg ? d(i.unit_weight_kg).toString() : "",
    expected_delivery_date: i.expected_delivery_date ?? "",
    notes: i.notes ?? "",
    open: false,
  };
}

const numOr0 = (v: string) => (v && !isNaN(Number(v)) ? v : "0");

export function OrderForm({
  clients,
  companyStateCode,
  defaultGstRate,
  order,
  items,
  defaultClientId,
  today,
  catalogue = [],
}: {
  clients: Pick<Client, "id" | "company_name" | "state_code" | "invoice_series">[];
  companyStateCode: string;
  defaultGstRate: string;
  catalogue?: CatalogueProduct[];
  order?: Order;
  items?: OrderItem[];
  defaultClientId?: string;
  today: string;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(saveOrder.bind(null, order?.id ?? null), {});
  const fe = state.fieldErrors ?? {};
  const [clientId, setClientId] = useState(order?.client_id ?? defaultClientId ?? (clients.length === 1 ? clients[0].id : ""));
  const [orderDate, setOrderDate] = useState(order?.order_date ?? today);
  const [expected, setExpected] = useState(order?.expected_delivery_date ?? "");
  const [notes, setNotes] = useState(order?.notes ?? "");
  const [confirmed, setConfirmed] = useState(order?.quotation_confirmed ?? false);
  const [lines, setLines] = useState<Line[]>(items?.length ? items.map(fromItem) : [blank()]);

  const client = clients.find((c) => c.id === clientId);
  const taxType = taxTypeFor(companyStateCode, client?.state_code) ?? "inter_state";

  const totals = useMemo(() => {
    const inv = invoiceTotals(
      lines.map((l) => ({ quantity: numOr0(l.quantity), rate: numOr0(l.unit_price_inr), gstRate: defaultGstRate })),
      taxType,
    );
    const weight = sum(lines.map((l) => (l.unit_weight_kg ? d(numOr0(l.quantity)).times(numOr0(l.unit_weight_kg)) : 0)));
    const missingWeight = lines.filter((l) => !l.unit_weight_kg).length;
    return { inv, weight, missingWeight };
  }, [lines, taxType, defaultGstRate]);

  async function lookup(l: Line) {
    if (!l.product_url) return;
    update(l.key, { lookup: { busy: true } });
    const r = await lookupProductAction(l.product_url);
    setLines((ls) =>
      ls.map((x) =>
        x.key !== l.key
          ? x
          : {
              ...x,
              // Only fill empty fields: never overwrite what the person typed, never invent anything.
              product_name: x.product_name || r.title || "",
              image_url: x.image_url || r.image || "",
              description: x.description || r.description || "",
              marketplace: x.marketplace || r.marketplace,
              product_id: x.product_name ? x.product_id : null,
              lookup: { busy: false, ok: r.ok, msg: r.ok ? "Details filled in from the page. Check them." : r.message },
            },
      ),
    );
  }

  const update = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const byName = useMemo(() => new Map(catalogue.map((c) => [c.name.trim().toLowerCase(), c])), [catalogue]);
  /** Typing or picking a catalogue name links the product and fills in what's blank (never the price). */
  const setName = (l: Line, name: string) => {
    const hit = byName.get(name.trim().toLowerCase());
    if (!hit) return update(l.key, { product_name: name, product_id: null });
    update(l.key, {
      product_name: hit.name,
      product_id: hit.id,
      hsn_code: l.hsn_code || hit.hsn_code || "",
      unit_weight_kg: l.unit_weight_kg || (hit.unit_weight_kg ? d(hit.unit_weight_kg).toString() : ""),
      product_url: l.product_url || hit.url || "",
      uom: hit.uom || l.uom,
    });
  };
  const move = (idx: number, dir: -1 | 1) =>
    setLines((ls) => {
      const n = [...ls];
      const j = idx + dir;
      if (j < 0 || j >= n.length) return ls;
      [n[idx], n[j]] = [n[j], n[idx]];
      return n;
    });

  const payload = JSON.stringify({
    client_id: clientId,
    order_date: orderDate,
    expected_delivery_date: expected || null,
    notes,
    quotation_confirmed: confirmed,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    items: lines.map(({ key, open, lookup: lookupState, ...l }) => ({
      ...l,
      marketplace: l.marketplace || null,
      unit_weight_kg: l.unit_weight_kg || null,
      expected_delivery_date: l.expected_delivery_date || null,
    })),
  });

  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="payload" value={payload} />
      {state.error && <Alert tone="red">{state.error}</Alert>}

      <Card>
        <CardHeader title="Order" description={order ? order.order_no : "The order number is assigned when you save."} />
        <CardBody className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Client" required error={fe.client_id} className="sm:col-span-2">
            <Select value={clientId} onChange={(e) => setClientId(e.target.value)} required>
              <option value="">Choose a client…</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.company_name} ({c.invoice_series})
                </option>
              ))}
            </Select>
            {clients.length === 0 && (
              <p className="mt-1 text-xs text-slate-500">
                No clients yet. <Link href="/clients/new" className="underline">Add one first.</Link>
              </p>
            )}
          </Field>
          <Field label="Order date" required error={fe.order_date}>
            <Input type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} required />
          </Field>
          <Field label="Client's expected delivery" error={fe.expected_delivery_date}>
            <Input type="date" value={expected} onChange={(e) => setExpected(e.target.value)} />
          </Field>
          <Field label="Order notes" className="sm:col-span-2 lg:col-span-3">
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
          </Field>
          <label className="flex items-center gap-2 self-end pb-2 text-sm text-slate-700">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="h-4 w-4" />
            Quotation confirmed by client
          </label>
        </CardBody>
      </Card>

      <div className="space-y-3">
        {lines.map((l, idx) => {
          const lineValue = d(numOr0(l.quantity)).times(numOr0(l.unit_price_inr));
          const lineWeight = l.unit_weight_kg ? d(numOr0(l.quantity)).times(numOr0(l.unit_weight_kg)) : null;
          const err = (k: string) => fe[`items.${idx}.${k}`];
          const hasErr = Object.keys(fe).some((k) => k.startsWith(`items.${idx}.`));
          return (
            <Card key={l.key} className={cn(hasErr && "border-red-300")}>
              <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-2.5 sm:px-5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-navy-50 text-xs font-semibold text-navy-800">{idx + 1}</span>
                <button type="button" className="min-w-0 flex-1 truncate text-left text-sm font-medium text-slate-800" onClick={() => update(l.key, { open: !l.open })}>
                  {l.product_name || "New product"}
                  <span className="ml-2 font-normal text-slate-500">
                    {l.quantity || 0} × {formatINR(numOr0(l.unit_price_inr))} = {formatINR(lineValue)}
                  </span>
                </button>
                <button type="button" aria-label="Move up" onClick={() => move(idx, -1)} disabled={idx === 0} className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30">
                  <ChevronUp className="h-4 w-4" />
                </button>
                <button type="button" aria-label="Move down" onClick={() => move(idx, 1)} disabled={idx === lines.length - 1} className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30">
                  <ChevronDown className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label="Remove product"
                  disabled={lines.length === 1}
                  onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                  className="rounded p-1 text-red-600 hover:bg-red-50 disabled:opacity-30"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              {(l.open || hasErr) && (
                <CardBody className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <Field label="Customer's product link" error={err("product_url")} className="sm:col-span-2" hint={l.lookup?.msg ?? "Paste the link and press Look up to fill in the name and picture."}>
                    <div className="flex gap-2">
                      <Input type="url" value={l.product_url} onChange={(e) => update(l.key, { product_url: e.target.value, lookup: undefined })} placeholder="https://www.amazon.com/…" />
                      <Button type="button" variant="secondary" disabled={!l.product_url || l.lookup?.busy} onClick={() => lookup(l)}>
                        {l.lookup?.busy ? "Looking…" : "Look up"}
                      </Button>
                    </div>
                  </Field>
                  {l.image_url && (
                    <div className="sm:col-span-2 lg:col-span-4">
                      <img src={l.image_url} alt="" className="h-20 w-20 rounded-lg border border-slate-200 object-contain" />
                    </div>
                  )}
                  <Field
                    label="Product name"
                    required
                    error={err("product_name")}
                    className="sm:col-span-2"
                    hint={(() => {
                      const hit = l.product_id ? catalogue.find((c) => c.id === l.product_id) : undefined;
                      if (hit) return hit.lastPrice ? `From your catalogue · last sold at ${formatINR(hit.lastPrice)}` : "From your catalogue";
                      return catalogue.length ? "Start typing to pick a product you've sold before." : undefined;
                    })()}
                  >
                    <Input value={l.product_name} onChange={(e) => setName(l, e.target.value)} list={catalogue.length ? "catalogue-products" : undefined} autoComplete="off" required />
                  </Field>
                  <Field label="Quantity" required error={err("quantity")}>
                    <Input inputMode="decimal" value={l.quantity} onChange={(e) => update(l.key, { quantity: e.target.value })} required />
                  </Field>
                  <Field label="Quoted price / unit (₹, ex-GST)" required error={err("unit_price_inr")}>
                    <Input inputMode="decimal" value={l.unit_price_inr} onChange={(e) => update(l.key, { unit_price_inr: e.target.value })} required />
                  </Field>
                  <Field
                    label="Weight per unit (kg)"
                    error={err("unit_weight_kg")}
                    hint={lineWeight ? `Line weight: ${lineWeight.toString()} kg` : "Needed to split logistics cost."}
                  >
                    <Input inputMode="decimal" value={l.unit_weight_kg} onChange={(e) => update(l.key, { unit_weight_kg: e.target.value })} className={cn(!l.unit_weight_kg && "border-amber-300")} />
                  </Field>
                  <Field label="HSN code" error={err("hsn_code")} hint="Printed on the invoice">
                    <Input inputMode="numeric" value={l.hsn_code} onChange={(e) => update(l.key, { hsn_code: e.target.value })} placeholder="84733030" />
                  </Field>
                  <Field label="Unit (UOM)">
                    <Input value={l.uom} onChange={(e) => update(l.key, { uom: e.target.value })} />
                  </Field>
                  <Field label="Marketplace of link">
                    <Select value={l.marketplace} onChange={(e) => update(l.key, { marketplace: e.target.value })}>
                      <option value="">—</option>
                      {MARKETPLACES.map((m) => (
                        <option key={m.value} value={m.value}>{m.label}</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Delivery date (if different)">
                    <Input type="date" value={l.expected_delivery_date} onChange={(e) => update(l.key, { expected_delivery_date: e.target.value })} />
                  </Field>
                  <Field label="Image link" error={err("image_url")}>
                    <Input type="url" value={l.image_url} onChange={(e) => update(l.key, { image_url: e.target.value })} />
                  </Field>
                  <Field label="Description" className="sm:col-span-2">
                    <Textarea value={l.description} onChange={(e) => update(l.key, { description: e.target.value })} rows={2} />
                  </Field>
                  <Field label="Notes" className="sm:col-span-2">
                    <Textarea value={l.notes} onChange={(e) => update(l.key, { notes: e.target.value })} rows={2} />
                  </Field>
                </CardBody>
              )}
            </Card>
          );
        })}
        {catalogue.length > 0 && (
          <datalist id="catalogue-products">
            {catalogue.map((c) => <option key={c.id} value={c.name} />)}
          </datalist>
        )}
        <Button type="button" variant="secondary" onClick={() => setLines((ls) => [...ls.map((x) => ({ ...x, open: false })), blank()])}>
          <Plus className="h-4 w-4" /> Add another product
        </Button>
      </div>

      <Card>
        <CardHeader title="Order value" description={client ? (taxType === "inter_state" ? "Different state from yours → IGST" : "Same state as yours → CGST + SGST") : "Choose a client to work out the GST type."} />
        <CardBody className="grid gap-2 text-sm sm:max-w-md sm:ml-auto">
          <Row label="Subtotal (ex-GST)" value={formatINR(totals.inv.taxable)} />
          {taxType === "inter_state" ? (
            <Row label={`IGST @ ${defaultGstRate}%`} value={formatINR(totals.inv.igst)} />
          ) : (
            <>
              <Row label={`CGST @ ${d(defaultGstRate).div(2).toString()}%`} value={formatINR(totals.inv.cgst)} />
              <Row label={`SGST @ ${d(defaultGstRate).div(2).toString()}%`} value={formatINR(totals.inv.sgst)} />
            </>
          )}
          <Row label="Invoice value (incl. GST)" value={formatINR(totals.inv.total)} strong />
          <Row label="Total shipment weight" value={`${totals.weight.toString()} kg`} />
          {totals.missingWeight > 0 && (
            <Alert tone="orange">
              {totals.missingWeight} product{totals.missingWeight > 1 ? "s have" : " has"} no weight yet. You can save now, but logistics cost can&apos;t be split until every weight is filled in.
            </Alert>
          )}
          <p className="text-xs text-slate-500">GST is shown for reference. It is never counted as revenue or profit.</p>
        </CardBody>
      </Card>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Link href={order ? `/orders/${order.id}` : "/orders"} className={buttonClass("secondary")}>
          Cancel
        </Link>
        <Button disabled={pending || !clientId}>{pending ? "Saving…" : order ? "Save changes" : "Create order"}</Button>
      </div>
    </form>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={cn("flex justify-between gap-4", strong && "border-t border-slate-200 pt-2 font-semibold text-slate-900")}>
      <span className={strong ? "" : "text-slate-600"}>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}
