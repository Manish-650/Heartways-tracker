"use client";
import { useActionState, useState, useTransition } from "react";
import { ActionForm } from "@/components/action-form";
import { Money } from "@/components/money";
import { Alert, Button, Field, Input, Select } from "@/components/ui";
import type { ActionState } from "@/lib/forms";
import { formatDate } from "@/lib/utils";
import { addOverhead, cancelOverhead } from "@/app/(app)/analytics/actions";

export const OVERHEAD_CATEGORIES = ["Packaging", "Courier to client", "Bank / payment charges", "Travel", "Software & subscriptions", "Rent & office", "Salaries", "Professional fees (CA, legal)", "Other"];

export interface OverheadRow {
  id: string;
  expense_date: string;
  category: string;
  description: string;
  amount_inr: string;
  cancelled: boolean;
}

export function OverheadList({ rows, canEdit }: { rows: OverheadRow[]; canEdit: boolean }) {
  const [pending, start] = useTransition();
  if (!rows.length) return <p className="text-sm text-slate-500">No other costs recorded.</p>;
  return (
    <ul className="space-y-1.5 text-sm">
      {rows.map((r) => (
        <li key={r.id} className={`flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 ${r.cancelled ? "opacity-50 line-through" : ""}`}>
          <span>{formatDate(r.expense_date)} · <b className="font-medium">{r.category}</b> · {r.description}</span>
          <span className="flex items-center gap-3">
            <Money value={r.amount_inr} className="font-medium" />
            {canEdit && !r.cancelled && (
              <button type="button" disabled={pending} className="text-xs text-red-600 hover:underline" onClick={() => confirm("Cancel this cost? It stays on record but no longer reduces profit.") && start(() => cancelOverhead(r.id))}>
                Cancel
              </button>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function OverheadForm({ orderId, today }: { orderId?: string; today: string }) {
  const [added, setAdded] = useState(0); // bumping the key clears the form after a successful add
  const [state, action, pending] = useActionState<ActionState, FormData>(async (prev, fd) => {
    const r = await addOverhead(prev, fd);
    if (r.ok) setAdded((n) => n + 1);
    return r;
  }, {});
  return (
    <div>
      <ActionForm key={added} action={action} className="grid gap-3 sm:grid-cols-[140px_180px_1fr_130px_auto] sm:items-end">
        {orderId && <input type="hidden" name="order_id" value={orderId} />}
        <Field label="Date"><Input type="date" name="expense_date" defaultValue={today} /></Field>
        <Field label="Category">
          <Select name="category" defaultValue="Packaging">{OVERHEAD_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Select>
        </Field>
        <Field label="What for"><Input name="description" placeholder={orderId ? "e.g. bubble wrap and box" : "e.g. CA fees for GST filing"} /></Field>
        <Field label="Amount (₹)"><Input name="amount_inr" inputMode="decimal" /></Field>
        <Button variant="secondary" disabled={pending}>{pending ? "Adding…" : "Add cost"}</Button>
      </ActionForm>
      {state.error && <div className="mt-2"><Alert tone="red">{state.error}</Alert></div>}
      {state.message && <div className="mt-2"><Alert tone="green">{state.message}</Alert></div>}
    </div>
  );
}
