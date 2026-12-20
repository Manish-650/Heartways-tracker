"use client";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { useActionState } from "react";
import { Alert, Button, buttonClass, Card, CardBody, Field, Input, Select, Textarea } from "@/components/ui";
import type { ActionState } from "@/lib/forms";
import type { Supplier } from "@/lib/types";
import { MARKETPLACES } from "@/lib/utils";
import { saveSupplier } from "./actions";

export function SupplierForm({ supplier }: { supplier?: Supplier }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(saveSupplier.bind(null, supplier?.id ?? null), {});
  const fe = state.fieldErrors ?? {};
  const v = (k: keyof Supplier) => (supplier?.[k] as string | null | undefined) ?? "";
  return (
    <ActionForm action={action} className="space-y-5">
      {state.error && <Alert tone="red">{state.error}</Alert>}
      <Card>
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Field label="Supplier / seller name" required error={fe.name}>
            <Input name="name" defaultValue={v("name")} required />
          </Field>
          <Field label="Marketplace" required error={fe.marketplace}>
            <Select name="marketplace" defaultValue={v("marketplace") || "other"}>
              {MARKETPLACES.map((m) => (
                <option key={m.value} value={m.value}>{m.label}</option>
              ))}
            </Select>
          </Field>
          <Field label="Country" error={fe.country}>
            <Input name="country" defaultValue={v("country")} placeholder="USA, China, India…" />
          </Field>
          <Field label="Website / store link" error={fe.website}>
            <Input name="website" type="url" defaultValue={v("website")} placeholder="https://" />
          </Field>
          <Field label="Contact name" error={fe.contact_name}>
            <Input name="contact_name" defaultValue={v("contact_name")} />
          </Field>
          <Field label="Phone" error={fe.phone}>
            <Input name="phone" type="tel" defaultValue={v("phone")} />
          </Field>
          <Field label="Email" error={fe.email}>
            <Input name="email" type="email" defaultValue={v("email")} />
          </Field>
          <Field label="Notes" className="sm:col-span-2" error={fe.notes}>
            <Textarea name="notes" defaultValue={v("notes")} />
          </Field>
        </CardBody>
      </Card>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Link href={supplier ? `/suppliers/${supplier.id}` : "/suppliers"} className={buttonClass("secondary")}>Cancel</Link>
        <Button disabled={pending}>{pending ? "Saving…" : supplier ? "Save changes" : "Add supplier"}</Button>
      </div>
    </ActionForm>
  );
}
