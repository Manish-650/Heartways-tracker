"use client";
import Link from "next/link";
import { useActionState, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Alert, Button, buttonClass, Card, CardBody, CardHeader, Field, Input, Select, Textarea } from "@/components/ui";
import { STATE_CODES, type TaxType } from "@/lib/finance/gst";
import { d, formatAmount, formatINR } from "@/lib/finance/money";
import { amountInWords } from "@/lib/finance/words";
import type { ActionState } from "@/lib/forms";
import { computeInvoice, type EditableLine } from "@/lib/invoice";
import { cn } from "@/lib/utils";
import { saveInvoice } from "./actions";

export interface InvoiceFormValues {
  kind: "tax_invoice" | "proforma";
  invoice_date: string;
  date_of_supply: string;
  due_date: string;
  place_of_supply: string;
  place_of_supply_state_code: string;
  tax_type: TaxType;
  reverse_charge: boolean;
  transport_mode: string;
  vehicle_no: string;
  freight_inr: string;
  freight_taxable: boolean;
  advance_inr: string;
  payment_terms: string;
  terms: string;
  notes: string;
  ship_to_billing: boolean;
}

export function InvoiceForm({
  invoiceId,
  orderId,
  orderNo,
  clientName,
  sellerStateCode,
  defaultGstRate,
  initial,
  initialLines,
}: {
  invoiceId: string | null;
  orderId: string;
  orderNo: string;
  clientName: string;
  sellerStateCode: string;
  defaultGstRate: string;
  initial: InvoiceFormValues;
  initialLines: EditableLine[];
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(saveInvoice.bind(null, invoiceId), {});
  const fe = state.fieldErrors ?? {};
  const [v, setV] = useState(initial);
  const [lines, setLines] = useState<EditableLine[]>(initialLines);
  const set = <K extends keyof InvoiceFormValues>(k: K, val: InvoiceFormValues[K]) => setV((x) => ({ ...x, [k]: val }));
  const setLine = (i: number, patch: Partial<EditableLine>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const calc = useMemo(() => computeInvoice(lines, v.tax_type, v.freight_inr || "0", v.freight_taxable, defaultGstRate), [lines, v.tax_type, v.freight_inr, v.freight_taxable, defaultGstRate]);
  const payable = calc.totals.total.minus(d(v.advance_inr || "0"));
  const payload = JSON.stringify({ ...v, order_id: orderId, lines });

  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="payload" value={payload} />
      {state.error && <Alert tone="red">{state.error}</Alert>}

      <Card>
        <CardHeader title={`${v.kind === "proforma" ? "Proforma invoice" : "Tax invoice"} for ${orderNo}`} description={`${clientName}. The invoice number is given when you issue it.`} />
        <CardBody className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Type">
            <Select value={v.kind} onChange={(e) => set("kind", e.target.value as InvoiceFormValues["kind"])}>
              <option value="tax_invoice">Tax invoice</option>
              <option value="proforma">Proforma invoice (quote / advance request)</option>
            </Select>
          </Field>
          <Field label="Invoice date" required error={fe.invoice_date}><Input type="date" value={v.invoice_date} onChange={(e) => set("invoice_date", e.target.value)} /></Field>
          <Field label="Date of supply"><Input type="date" value={v.date_of_supply} onChange={(e) => set("date_of_supply", e.target.value)} /></Field>
          <Field label="Payment due" hint="Marks the invoice overdue after this date."><Input type="date" value={v.due_date} onChange={(e) => set("due_date", e.target.value)} /></Field>
          <Field label="Place of supply" required error={fe.place_of_supply} className="sm:col-span-2"><Input value={v.place_of_supply} onChange={(e) => set("place_of_supply", e.target.value)} /></Field>
          <Field label="Place of supply state code" error={fe.place_of_supply_state_code}>
            <Select
              value={v.place_of_supply_state_code}
              onChange={(e) => {
                const code = e.target.value;
                setV((x) => ({ ...x, place_of_supply_state_code: code, tax_type: code ? (code === sellerStateCode ? "intra_state" : "inter_state") : x.tax_type }));
              }}
            >
              <option value="">—</option>
              {Object.entries(STATE_CODES).map(([c, n]) => <option key={c} value={c}>{c} · {n}</option>)}
            </Select>
          </Field>
          <Field label="GST" hint={v.tax_type === "inter_state" ? "Other state → IGST" : v.tax_type === "intra_state" ? "Same state → CGST + SGST" : "No GST charged: check with your CA"}>
            <Select value={v.tax_type} onChange={(e) => set("tax_type", e.target.value as TaxType)}>
              <option value="inter_state">IGST (inter-state)</option>
              <option value="intra_state">CGST + SGST (same state)</option>
              <option value="none">No GST (exempt / zero-rated)</option>
            </Select>
          </Field>
          <Field label="Transport mode"><Input value={v.transport_mode} onChange={(e) => set("transport_mode", e.target.value)} /></Field>
          <Field label="Vehicle number"><Input value={v.vehicle_no} onChange={(e) => set("vehicle_no", e.target.value)} /></Field>
          <Field label="Reverse charge">
            <Select value={v.reverse_charge ? "Y" : "N"} onChange={(e) => set("reverse_charge", e.target.value === "Y")}>
              <option value="N">No</option>
              <option value="Y">Yes</option>
            </Select>
          </Field>
          <label className="flex items-center gap-2 self-end pb-2 text-sm text-slate-700">
            <input type="checkbox" checked={v.ship_to_billing} onChange={(e) => set("ship_to_billing", e.target.checked)} />
            Ship to the billing address
          </label>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Lines" description="Filled in from the order's products not yet invoiced. Edit quantities to invoice part of an order." />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="bg-slate-50 text-left text-xs text-slate-500">
                <th className="px-3 py-2 font-medium">Description</th>
                <th className="px-2 py-2 font-medium">HSN/SAC</th>
                <th className="px-2 py-2 font-medium">UOM</th>
                <th className="px-2 py-2 font-medium">Qty</th>
                <th className="px-2 py-2 font-medium">Rate</th>
                <th className="px-2 py-2 font-medium">Discount ₹</th>
                <th className="px-2 py-2 font-medium">GST %</th>
                <th className="px-2 py-2 text-right font-medium">Taxable</th>
                <th className="px-2 py-2 text-right font-medium">Total</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i} className={cn("border-t border-slate-100 align-top", Object.keys(fe).some((k) => k.startsWith(`lines.${i}.`)) && "bg-red-50")}>
                  <td className="px-3 py-2"><Textarea aria-label={`Line ${i + 1} description`} value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} rows={2} className="min-h-[56px]" /></td>
                  <td className="px-2 py-2"><Input aria-label={`Line ${i + 1} HSN`} value={l.hsn_code} onChange={(e) => setLine(i, { hsn_code: e.target.value })} className="w-24" /></td>
                  <td className="px-2 py-2"><Input aria-label={`Line ${i + 1} UOM`} value={l.uom} onChange={(e) => setLine(i, { uom: e.target.value })} className="w-16" /></td>
                  <td className="px-2 py-2"><Input aria-label={`Line ${i + 1} quantity`} inputMode="decimal" value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} className="w-20" /></td>
                  <td className="px-2 py-2"><Input aria-label={`Line ${i + 1} rate`} inputMode="decimal" value={l.rate} onChange={(e) => setLine(i, { rate: e.target.value })} className="w-28" /></td>
                  <td className="px-2 py-2"><Input aria-label={`Line ${i + 1} discount`} inputMode="decimal" value={l.discount} onChange={(e) => setLine(i, { discount: e.target.value })} className="w-24" /></td>
                  <td className="px-2 py-2"><Input aria-label={`Line ${i + 1} GST rate`} inputMode="decimal" value={l.gst_rate} onChange={(e) => setLine(i, { gst_rate: e.target.value })} className="w-16" /></td>
                  <td className="px-2 py-2 text-right tabular-nums">{formatAmount(calc.totals.lines[i].taxable)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{formatAmount(calc.totals.lines[i].total)}</td>
                  <td className="px-2 py-2">
                    <button type="button" aria-label="Remove line" disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} className="rounded p-1 text-red-600 hover:bg-red-50 disabled:opacity-30">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <CardBody className="border-t border-slate-100">
          <Button type="button" variant="secondary" size="sm" onClick={() => setLines((ls) => [...ls, { order_item_id: null, description: "", hsn_code: "", uom: "Nos", quantity: "1", rate: "0", discount: "0", gst_rate: defaultGstRate }])}>
            <Plus className="h-4 w-4" /> Add line
          </Button>
        </CardBody>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Charges and terms" />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            <Field label="Carriage & freight (₹)" error={fe.freight_inr}><Input inputMode="decimal" value={v.freight_inr} onChange={(e) => set("freight_inr", e.target.value)} /></Field>
            <label className="flex items-center gap-2 self-end pb-2 text-sm text-slate-700">
              <input type="checkbox" checked={v.freight_taxable} onChange={(e) => set("freight_taxable", e.target.checked)} /> Charge GST on freight
            </label>
            {v.kind === "tax_invoice" && (
              <Field label="Advance received (₹)" error={fe.advance_inr} hint="Printed on the invoice and deducted from what's payable." className="sm:col-span-2">
                <Input inputMode="decimal" value={v.advance_inr} onChange={(e) => set("advance_inr", e.target.value)} />
              </Field>
            )}
            <Field label="Payment terms" className="sm:col-span-2"><Input value={v.payment_terms} onChange={(e) => set("payment_terms", e.target.value)} /></Field>
            <Field label="Terms printed on the invoice" className="sm:col-span-2"><Textarea value={v.terms} onChange={(e) => set("terms", e.target.value)} rows={2} /></Field>
            <Field label="Internal notes (not printed)" className="sm:col-span-2"><Textarea value={v.notes} onChange={(e) => set("notes", e.target.value)} rows={2} /></Field>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Totals" />
          <CardBody className="space-y-2 text-sm">
            <Row label="Amount" value={calc.totals.amount} />
            {calc.totals.discount.gt(0) && <Row label="Less discount" value={calc.totals.discount.neg()} />}
            <Row label="Taxable amount" value={calc.totals.taxable} />
            {calc.totals.cgst.gt(0) && <Row label="CGST" value={calc.totals.cgst} />}
            {calc.totals.sgst.gt(0) && <Row label="SGST" value={calc.totals.sgst} />}
            {calc.totals.igst.gt(0) && <Row label="IGST" value={calc.totals.igst} />}
            {calc.totals.freight.gt(0) && <Row label="Carriage & freight" value={calc.totals.freight} />}
            <Row label="Invoice total" value={calc.totals.total} strong />
            {d(v.advance_inr || "0").gt(0) && v.kind === "tax_invoice" && (
              <>
                <Row label="Advance received" value={d(v.advance_inr).neg()} />
                <Row label="Payable" value={payable} strong />
              </>
            )}
            <p className="pt-2 text-xs text-slate-500">{amountInWords(v.kind === "tax_invoice" ? payable : calc.totals.total)}</p>
          </CardBody>
        </Card>
      </div>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Link href={invoiceId ? `/invoices/${invoiceId}` : `/orders/${orderId}`} className={buttonClass("secondary")}>Cancel</Link>
        <Button disabled={pending}>{pending ? "Saving…" : "Save draft"}</Button>
      </div>
    </form>
  );
}

function Row({ label, value, strong }: { label: string; value: ReturnType<typeof d>; strong?: boolean }) {
  return (
    <div className={cn("flex justify-between gap-4", strong && "border-t border-slate-200 pt-2 font-semibold text-slate-900")}>
      <span className={strong ? "" : "text-slate-600"}>{label}</span>
      <span className="tabular-nums">{formatINR(value)}</span>
    </div>
  );
}
