"use client";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { useActionState } from "react";
import { Alert, Button, buttonClass, Card, CardBody, CardHeader, Field, Input, Select, Textarea } from "@/components/ui";
import { STATE_CODES } from "@/lib/finance/gst";
import type { ActionState } from "@/lib/forms";
import type { Client } from "@/lib/types";
import { saveClient } from "./actions";

export function ClientForm({ client }: { client?: Client }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(saveClient.bind(null, client?.id ?? null), {});
  const fe = state.fieldErrors ?? {};
  const v = (k: keyof Client) => (client?.[k] as string | null | undefined) ?? "";

  return (
    <ActionForm action={action} className="space-y-5">
      {state.error && <Alert tone="red">{state.error}</Alert>}
      <Card>
        <CardHeader title="Company" />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Field label="Company name" required error={fe.company_name} className="sm:col-span-2">
            <Input name="company_name" defaultValue={v("company_name")} required />
          </Field>
          <Field label="Contact person" error={fe.contact_person}>
            <Input name="contact_person" defaultValue={v("contact_person")} />
          </Field>
          <Field label="Phone" error={fe.phone}>
            <Input name="phone" type="tel" defaultValue={v("phone")} />
          </Field>
          <Field label="Email" error={fe.email}>
            <Input name="email" type="email" defaultValue={v("email")} />
          </Field>
          <Field label="GSTIN" error={fe.gstin} hint="Checked for format. Leave blank if unregistered.">
            <Input name="gstin" defaultValue={v("gstin")} className="uppercase" maxLength={15} />
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Addresses" />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Field label="Billing address" error={fe.billing_address}>
            <Textarea name="billing_address" defaultValue={v("billing_address")} rows={3} />
          </Field>
          <Field label="Shipping address" hint="Leave blank to use the billing address." error={fe.shipping_address}>
            <Textarea name="shipping_address" defaultValue={v("shipping_address")} rows={3} />
          </Field>
          <Field label="City" error={fe.city}>
            <Input name="city" defaultValue={v("city")} />
          </Field>
          <Field label="State" error={fe.state}>
            <Input name="state" defaultValue={v("state")} list="states" />
            <datalist id="states">
              {Object.values(STATE_CODES).map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </Field>
          <Field label="State code (GST)" hint="Filled from the GSTIN if blank. Decides IGST vs CGST+SGST." error={fe.state_code}>
            <Select name="state_code" defaultValue={v("state_code")}>
              <option value="">—</option>
              {Object.entries(STATE_CODES).map(([code, name]) => (
                <option key={code} value={code}>
                  {code} · {name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="PIN code" error={fe.pincode}>
            <Input name="pincode" inputMode="numeric" defaultValue={v("pincode")} />
          </Field>
          <Field label="Country" error={fe.country}>
            <Input name="country" defaultValue={v("country") || "India"} />
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Billing" />
        <CardBody className="grid gap-4 sm:grid-cols-3">
          <Field label="Invoice series" required hint="E.g. M → 2026-27/M/19" error={fe.invoice_series}>
            <Input name="invoice_series" defaultValue={v("invoice_series")} className="uppercase" maxLength={4} required />
          </Field>
          <Field label="Payment terms" error={fe.payment_terms}>
            <Input name="payment_terms" defaultValue={v("payment_terms")} placeholder="100% After Delivery" />
          </Field>
          <Field label="Days to pay" hint="Used to mark invoices overdue." error={fe.payment_terms_days}>
            <Input name="payment_terms_days" inputMode="numeric" defaultValue={client?.payment_terms_days ?? ""} />
          </Field>
          <Field label="Notes" className="sm:col-span-3" error={fe.notes}>
            <Textarea name="notes" defaultValue={v("notes")} />
          </Field>
        </CardBody>
      </Card>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Link href={client ? `/clients/${client.id}` : "/clients"} className={buttonClass("secondary")}>
          Cancel
        </Link>
        <Button disabled={pending}>{pending ? "Saving…" : client ? "Save changes" : "Add client"}</Button>
      </div>
    </ActionForm>
  );
}
