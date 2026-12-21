"use client";
import { useActionState, useState, useTransition } from "react";
import { ActionForm } from "@/components/action-form";
import { Money } from "@/components/money";
import { Alert, Badge, Button, Field, Input, Select } from "@/components/ui";
import type { ActionState } from "@/lib/forms";
import { formatDate } from "@/lib/utils";
import { recordPayment, reversePayment } from "@/app/(app)/invoices/actions";

export interface PaymentRow {
  id: string;
  payment_date: string;
  amount: string;
  kind: "payment" | "reversal" | "adjustment";
  reverses_payment_id: string | null;
  method: string | null;
  reference: string | null;
  notes: string | null;
}

export const METHODS = ["NEFT", "RTGS", "IMPS", "UPI", "Cheque", "Cash", "Other"];

export function PaymentHistory({ rows, canFinance }: { rows: PaymentRow[]; canFinance: boolean }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState("");
  const reversed = new Set(rows.filter((r) => r.reverses_payment_id).map((r) => r.reverses_payment_id));
  if (!rows.length) return <p className="text-sm text-slate-500">No payments recorded yet.</p>;
  return (
    <div className="space-y-2">
      {err && <Alert tone="red">{err}</Alert>}
      <ul className="space-y-1.5 text-sm">
        {rows.map((r) => (
          <li key={r.id} className={`flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 ${r.kind === "reversal" ? "bg-red-50" : "bg-slate-50"} ${reversed.has(r.id) ? "opacity-50" : ""}`}>
            <span>
              {formatDate(r.payment_date)} · {r.kind === "reversal" ? <Badge tone="red">Reversal</Badge> : r.method || "Payment"}
              {r.reference && <span className="text-slate-500"> · Ref {r.reference}</span>}
              {r.notes && <span className="text-slate-500"> · {r.notes}</span>}
            </span>
            <span className="flex items-center gap-3">
              <Money value={r.amount} className="font-medium" />
              {canFinance && r.kind === "payment" && !reversed.has(r.id) && (
                <button
                  type="button"
                  disabled={pending}
                  className="text-xs text-red-600 hover:underline"
                  onClick={() => {
                    const reason = prompt("Why reverse this payment? (e.g. bounced cheque, wrong amount). A reversal entry is added; nothing is deleted.");
                    if (reason)
                      start(async () => {
                        const res = await reversePayment(r.id, reason);
                        setErr(res.error ?? "");
                      });
                  }}
                >
                  Reverse
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function RecordPaymentForm({ invoiceId, balance, today }: { invoiceId: string; balance: string; today: string }) {
  const [n, setN] = useState(0);
  const [state, action, pending] = useActionState<ActionState, FormData>(async (prev, fd) => {
    const r = await recordPayment(prev, fd);
    if (r.ok) setN((x) => x + 1);
    return r;
  }, {});
  return (
    <div className="space-y-2">
      <ActionForm key={n} action={action} className="grid gap-3 sm:grid-cols-[150px_150px_130px_1fr_auto] sm:items-end">
        <input type="hidden" name="invoice_id" value={invoiceId} />
        <Field label="Date received"><Input type="date" name="payment_date" defaultValue={today} /></Field>
        <Field label="Amount (₹)"><Input name="amount" inputMode="decimal" defaultValue={Number(balance) > 0 ? balance : ""} /></Field>
        <Field label="Method"><Select name="method" defaultValue="NEFT">{METHODS.map((m) => <option key={m}>{m}</option>)}</Select></Field>
        <Field label="Reference / UTR"><Input name="reference" /></Field>
        <Button variant="success" disabled={pending}>{pending ? "Saving…" : "Record payment"}</Button>
      </ActionForm>
      {state.error && <Alert tone="red">{state.error}</Alert>}
      {state.message && <Alert tone="green">{state.message}</Alert>}
    </div>
  );
}
