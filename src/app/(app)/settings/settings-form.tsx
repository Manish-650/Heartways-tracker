"use client";
import { ImageField } from "@/components/image-field";
import { ActionForm } from "@/components/action-form";
import { useActionState } from "react";
import { Alert, Button, Card, CardBody, CardHeader, Field, Input, Select, Textarea } from "@/components/ui";
import { formatInvoiceNumber } from "@/lib/finance/invoice-number";
import { STATE_CODES } from "@/lib/finance/gst";
import type { ActionState } from "@/lib/forms";
import type { CompanySettings } from "@/lib/types";
import { saveSettings, setSeriesNumber } from "./actions";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function SettingsForm({ s }: { s: CompanySettings }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(saveSettings, {});
  const fe = state.fieldErrors ?? {};
  const t = (k: keyof CompanySettings) => String(s[k] ?? "");
  return (
    <ActionForm action={action} className="space-y-5">
      {state.error && <Alert tone="red">{state.error}</Alert>}
      {state.message && <Alert tone="green">{state.message}</Alert>}
      <Card>
        <CardHeader title="Company" description="Printed on every invoice." />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Field label="Company name" required error={fe.company_name} className="sm:col-span-2"><Input name="company_name" defaultValue={t("company_name")} /></Field>
          <Field label="Registered address" error={fe.address} className="sm:col-span-2"><Textarea name="address" defaultValue={t("address")} rows={2} /></Field>
          <Field label="City" error={fe.city}><Input name="city" defaultValue={t("city")} /></Field>
          <Field label="State" error={fe.state}><Input name="state" defaultValue={t("state")} /></Field>
          <Field label="State code" error={fe.state_code} hint="Decides IGST vs CGST+SGST on invoices.">
            <Select name="state_code" defaultValue={t("state_code")}>
              <option value="">—</option>
              {Object.entries(STATE_CODES).map(([c, n]) => <option key={c} value={c}>{c} · {n}</option>)}
            </Select>
          </Field>
          <Field label="PIN code" error={fe.pincode}><Input name="pincode" defaultValue={t("pincode")} /></Field>
          <Field label="GSTIN" error={fe.gstin}><Input name="gstin" defaultValue={t("gstin")} className="uppercase" maxLength={15} /></Field>
          <Field label="PAN" error={fe.pan}><Input name="pan" defaultValue={t("pan")} className="uppercase" maxLength={10} /></Field>
          <Field label="Phone" error={fe.phone}><Input name="phone" defaultValue={t("phone")} /></Field>
          <Field label="Email" error={fe.email}><Input name="email" type="email" defaultValue={t("email")} /></Field>
          <Field label="Company stamp / signature" error={fe.signature_url} hint="Printed above “Authorized Signatory” on invoices.">
            <ImageField name="signature_url" defaultValue={t("signature_url")} label="company stamp" />
          </Field>
          <Field label="Logo" error={fe.logo_url} hint="Optional. Shown at the top of invoices, beside your company name.">
            <ImageField name="logo_url" defaultValue={t("logo_url")} label="logo" />
          </Field>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Bank details" description="Printed on invoices. Stored in your database, not in the code." />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Field label="Bank name" error={fe.bank_name}><Input name="bank_name" defaultValue={t("bank_name")} /></Field>
          <Field label="Account name" error={fe.bank_account_name}><Input name="bank_account_name" defaultValue={t("bank_account_name")} /></Field>
          <Field label="Account number" error={fe.bank_account_no}><Input name="bank_account_no" inputMode="numeric" defaultValue={t("bank_account_no")} /></Field>
          <Field label="IFSC" error={fe.bank_ifsc}><Input name="bank_ifsc" defaultValue={t("bank_ifsc")} className="uppercase" /></Field>
          <Field label="Branch" error={fe.bank_branch}><Input name="bank_branch" defaultValue={t("bank_branch")} /></Field>
          <Field label="Payable at" error={fe.payable_at}><Input name="payable_at" defaultValue={t("payable_at")} /></Field>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Finance & invoicing" />
        <CardBody className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Default currency"><Input value="INR (₹)" disabled /></Field>
          <Field label="Default GST rate (%)" error={fe.default_gst_rate}><Input name="default_gst_rate" inputMode="decimal" defaultValue={t("default_gst_rate")} /></Field>
          <Field label="Financial year starts" error={fe.fy_start_month}>
            <Select name="fy_start_month" defaultValue={t("fy_start_month")}>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</Select>
          </Field>
          <Field label="Invoice number pattern" error={fe.invoice_number_pattern} hint={`Example: ${formatInvoiceNumber("2026-27", "M", 19, s.invoice_number_pattern, s.invoice_seq_padding)}`}>
            <Input name="invoice_number_pattern" defaultValue={t("invoice_number_pattern")} />
          </Field>
          <Field label="Numbering" hint="Your past invoices continued 2025-26/M/02 → 2026-27/M/03.">
            <Select name="invoice_number_reset_yearly" defaultValue={s.invoice_number_reset_yearly ? "true" : "false"}>
              <option value="false">One running number across years</option>
              <option value="true">Restart at 1 each financial year</option>
            </Select>
          </Field>
          <Field label="Pad number with zeros to" error={fe.invoice_seq_padding} hint="0 = no padding (…/M/19)">
            <Input name="invoice_seq_padding" inputMode="numeric" defaultValue={t("invoice_seq_padding")} />
          </Field>
          <Field label="Transport mode (default)" error={fe.default_transport_mode}><Input name="default_transport_mode" defaultValue={t("default_transport_mode")} /></Field>
          <Field label="Payment terms (default)" error={fe.default_payment_terms}><Input name="default_payment_terms" defaultValue={t("default_payment_terms")} /></Field>
          <Field label="Days to pay (default)" error={fe.default_payment_days}><Input name="default_payment_days" inputMode="numeric" defaultValue={t("default_payment_days")} /></Field>
          <Field label="Rounding"><Input value="Half-up to the paisa, per line" disabled /></Field>
          <Field label="Invoice terms & conditions" error={fe.invoice_terms} className="sm:col-span-2 lg:col-span-3"><Textarea name="invoice_terms" defaultValue={t("invoice_terms")} /></Field>
        </CardBody>
      </Card>
      <div className="flex justify-end"><Button disabled={pending}>{pending ? "Saving…" : "Save settings"}</Button></div>
    </ActionForm>
  );
}

export function SeriesForm({ defaultFy }: { defaultFy: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(setSeriesNumber, {});
  return (
    <ActionForm action={action} className="grid gap-3 sm:grid-cols-4 sm:items-end">
      <Field label="Series"><Input name="series" placeholder="M" className="uppercase" maxLength={4} required /></Field>
      <Field label="Financial year" hint="ALL = running number across years"><Input name="fy" defaultValue={defaultFy} required /></Field>
      <Field label="Last number used"><Input name="last_number" inputMode="numeric" required /></Field>
      <Button variant="secondary" disabled={pending}>Set</Button>
      {state.error && <div className="sm:col-span-4"><Alert tone="red">{state.error}</Alert></div>}
      {state.message && <div className="sm:col-span-4"><Alert tone="green">{state.message}</Alert></div>}
    </ActionForm>
  );
}
