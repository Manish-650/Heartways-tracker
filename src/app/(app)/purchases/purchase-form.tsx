"use client";
import Link from "next/link";
import { useActionState, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { Alert, Button, buttonClass, Card, CardBody, CardHeader, Field, Input, Select, Textarea } from "@/components/ui";
import { convertPurchase } from "@/lib/finance/currency";
import { d, formatINR, formatUSD } from "@/lib/finance/money";
import type { ActionState } from "@/lib/forms";
import type { Purchase, Supplier } from "@/lib/types";
import { MARKETPLACES } from "@/lib/utils";
import { savePurchase } from "./actions";

export function PurchaseForm({
  itemId,
  backHref,
  suppliers,
  purchase,
  defaultQty,
  today,
}: {
  itemId: string;
  backHref: string;
  suppliers: Pick<Supplier, "id" | "name" | "marketplace">[];
  purchase?: Purchase;
  defaultQty: string;
  today: string;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(savePurchase.bind(null, purchase?.id ?? null), {});
  const fe = state.fieldErrors ?? {};
  const [supplierId, setSupplierId] = useState(purchase?.supplier_id ?? (suppliers.length ? "" : "__new"));
  const [marketplace, setMarketplace] = useState<string>(purchase?.marketplace ?? "amazon_com");
  const [date, setDate] = useState(purchase?.purchase_date ?? today);
  const [qty, setQty] = useState(purchase ? d(purchase.quantity).toString() : defaultQty);
  const [price, setPrice] = useState(purchase ? d(purchase.unit_price).toString() : "");
  const [currency, setCurrency] = useState<"INR" | "USD">(purchase?.currency ?? "USD");
  const [rate, setRate] = useState(purchase && purchase.currency === "USD" ? d(purchase.exchange_rate).toString() : "");
  const [rateSource, setRateSource] = useState(purchase?.rate_source ?? "manual");
  const [rateDate, setRateDate] = useState(purchase?.rate_date ?? "");
  const [actual, setActual] = useState(purchase?.amount_inr_actual ? d(purchase.amount_inr_actual).toString() : "");
  const [status, setStatus] = useState<string>(purchase?.status ?? "ordered");
  const [fx, setFx] = useState<{ loading: boolean; msg?: string }>({ loading: false });

  const preview = useMemo(() => {
    const ok = (v: string) => v && Number.isFinite(Number(v));
    if (!ok(qty) || !ok(price) || (currency === "USD" && !ok(rate))) return null;
    return convertPurchase({ quantity: qty, unitPrice: price, currency, exchangeRate: currency === "INR" ? 1 : rate, actualInr: actual || null });
  }, [qty, price, currency, rate, actual]);

  async function fetchRate() {
    setFx({ loading: true });
    try {
      const r = await fetch(`/api/fx?date=${date}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Rate lookup failed");
      setRate(j.rate);
      setRateSource("frankfurter");
      setRateDate(j.date);
      setFx({ loading: false, msg: `Reference rate for ${j.date}: ₹${j.rate} per USD. Change it if your bank charged differently.` });
    } catch (e) {
      setFx({ loading: false, msg: (e as Error).message });
    }
  }

  return (
    <ActionForm action={action} className="space-y-5">
      <input type="hidden" name="order_item_id" value={itemId} />
      <input type="hidden" name="rate_source" value={rateSource} />
      <input type="hidden" name="rate_date" value={rateDate} />
      {state.error && <Alert tone="red">{state.error}</Alert>}
      <Card>
        <CardHeader title="Supplier" />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Field label="Supplier" required error={fe.supplier_id}>
            <Select name="supplier_id" value={supplierId === "__new" ? "" : supplierId} onChange={(e) => setSupplierId(e.target.value || "__new")}>
              <option value="">+ New supplier…</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </Select>
          </Field>
          {(supplierId === "__new" || supplierId === "") && (
            <Field label="New supplier name" required error={fe.new_supplier_name} hint="Saved to your supplier list.">
              <Input name="new_supplier_name" placeholder="e.g. seller name on Amazon.com" />
            </Field>
          )}
          <Field label="Marketplace" required>
            <Select name="marketplace" value={marketplace} onChange={(e) => setMarketplace(e.target.value)}>
              {MARKETPLACES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </Select>
          </Field>
          <Field label="Purchase link" error={fe.purchase_url}>
            <Input name="purchase_url" type="url" defaultValue={purchase?.purchase_url ?? ""} placeholder="https://" />
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Price" description="Each purchase keeps its own exchange rate forever: changing rates later never alters it." />
        <CardBody className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Purchase date" required error={fe.purchase_date}>
            <Input name="purchase_date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </Field>
          <Field label="Quantity bought" required error={fe.quantity}>
            <Input name="quantity" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} required />
          </Field>
          <Field label="Currency" required>
            <Select name="currency" value={currency} onChange={(e) => setCurrency(e.target.value as "INR" | "USD")}>
              <option value="USD">USD ($)</option>
              <option value="INR">INR (₹)</option>
            </Select>
          </Field>
          <Field label={`Price per unit (${currency === "USD" ? "$" : "₹"})`} required error={fe.unit_price}>
            <Input name="unit_price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} required />
          </Field>
          {currency === "USD" && (
            <>
              <Field label="Exchange rate (₹ per $1)" required error={fe.exchange_rate} hint={rateSource === "frankfurter" ? `Reference rate, ${rateDate}` : "Typed by you"}>
                <div className="flex gap-2">
                  <Input name="exchange_rate" inputMode="decimal" value={rate} onChange={(e) => { setRate(e.target.value); setRateSource("manual"); setRateDate(date); }} required />
                  <Button type="button" variant="secondary" onClick={fetchRate} disabled={fx.loading} title="Get the reference rate for this date">
                    <RefreshCw className={fx.loading ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
                  </Button>
                </div>
              </Field>
              <Field label="Rupees actually charged (optional)" error={fe.amount_inr_actual} hint="From your bank or card statement, including forex fees. Used for profit when filled in." className="lg:col-span-2">
                <Input name="amount_inr_actual" inputMode="decimal" value={actual} onChange={(e) => setActual(e.target.value)} />
              </Field>
            </>
          )}
          {currency === "INR" && <input type="hidden" name="exchange_rate" value="1" />}
          {fx.msg && <div className="sm:col-span-2 lg:col-span-4"><Alert tone="blue">{fx.msg}</Alert></div>}
          <div className="rounded-lg bg-slate-50 p-3 text-sm sm:col-span-2 lg:col-span-4">
            {preview ? (
              <div className="flex flex-wrap gap-x-6 gap-y-1">
                <span>Total: <b className="tabular-nums">{currency === "USD" ? formatUSD(preview.originalAmount) : formatINR(preview.originalAmount)}</b></span>
                {currency === "USD" && <span>At the rate: <b className="tabular-nums">{formatINR(preview.computedInr)}</b></span>}
                <span>Cost used for profit: <b className="tabular-nums">{formatINR(preview.costInr)}</b>{preview.usesActualInr && " (actual)"}</span>
                {preview.unitCostInr && <span>Per unit: <b className="tabular-nums">{formatINR(preview.unitCostInr)}</b></span>}
              </div>
            ) : (
              <span className="text-slate-500">Fill in quantity, price{currency === "USD" ? " and rate" : ""} to see the rupee cost.</span>
            )}
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Delivery from supplier" />
        <CardBody className="grid gap-4 sm:grid-cols-3">
          <Field label="Status">
            <Select name="status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="ordered">Ordered</option>
              <option value="received">Received</option>
              <option value="cancelled">Cancelled (not counted)</option>
            </Select>
          </Field>
          <Field label="Expected from supplier"><Input name="expected_delivery_date" type="date" defaultValue={purchase?.expected_delivery_date ?? ""} /></Field>
          <Field label="Received on"><Input name="received_date" type="date" defaultValue={purchase?.received_date ?? ""} /></Field>
          <Field label="Notes" className="sm:col-span-3"><Textarea name="notes" defaultValue={purchase?.notes ?? ""} /></Field>
        </CardBody>
      </Card>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Link href={backHref} className={buttonClass("secondary")}>Cancel</Link>
        <Button disabled={pending}>{pending ? "Saving…" : purchase ? "Save purchase" : "Record purchase"}</Button>
      </div>
    </ActionForm>
  );
}
