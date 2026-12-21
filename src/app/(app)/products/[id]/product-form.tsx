"use client";
import { useActionState } from "react";
import { ActionForm } from "@/components/action-form";
import { Alert, Button, Field, Input, Textarea } from "@/components/ui";
import type { ActionState } from "@/lib/forms";
import { saveProduct, setProductArchived } from "../actions";

export interface ProductFormValues {
  id: string;
  name: string;
  hsn_code: string;
  uom: string;
  unit_weight_kg: string | null;
  url: string;
  notes: string;
  archived_at: string | null;
}

export function ProductForm({ product }: { product: ProductFormValues }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(saveProduct.bind(null, product.id), {});
  const fe = state.fieldErrors ?? {};
  return (
    <ActionForm action={action} className="grid gap-4 sm:grid-cols-2">
      {state.error && <div className="sm:col-span-2"><Alert tone="red">{state.error}</Alert></div>}
      {state.ok && state.message && <div className="sm:col-span-2"><Alert tone="green">{state.message}</Alert></div>}
      <Field label="Name" required error={fe.name} className="sm:col-span-2">
        <Input name="name" defaultValue={product.name} required />
      </Field>
      <Field label="HSN code" error={fe.hsn_code} hint="Used on new invoices">
        <Input name="hsn_code" defaultValue={product.hsn_code ?? ""} inputMode="numeric" placeholder="e.g. 85444299" />
      </Field>
      <Field label="Weight per unit (kg)" error={fe.unit_weight_kg} hint="Splits shipping cost by weight">
        <Input name="unit_weight_kg" defaultValue={product.unit_weight_kg ?? ""} inputMode="decimal" />
      </Field>
      <Field label="Unit" error={fe.uom}>
        <Input name="uom" defaultValue={product.uom || "Nos"} />
      </Field>
      <Field label="Product link" error={fe.url}>
        <Input name="url" type="url" defaultValue={product.url ?? ""} placeholder="https://" />
      </Field>
      <Field label="Notes" error={fe.notes} className="sm:col-span-2">
        <Textarea name="notes" defaultValue={product.notes ?? ""} />
      </Field>
      <div className="flex flex-col-reverse gap-2 sm:col-span-2 sm:flex-row sm:justify-between">
        <Button type="button" variant="secondary" onClick={() => setProductArchived(product.id, !product.archived_at)}>
          {product.archived_at ? "Bring back to catalogue" : "Hide from catalogue"}
        </Button>
        <Button disabled={pending}>{pending ? "Saving…" : "Save product"}</Button>
      </div>
    </ActionForm>
  );
}
