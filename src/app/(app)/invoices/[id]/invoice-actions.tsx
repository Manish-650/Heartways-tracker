"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { Download, Pencil, Send } from "lucide-react";
import { Alert, Button, buttonClass, Input } from "@/components/ui";
import { cancelInvoice, issueInvoice, markInvoiceSent } from "../actions";

export function InvoiceActions({ id, status, canFinance, today }: { id: string; status: string; canFinance: boolean; today: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ tone: "red" | "green"; text: string } | null>(null);
  const [sentDate, setSentDate] = useState(today);
  const run = (fn: () => Promise<{ error?: string; number?: string }>, ok: (r: { number?: string }) => string) =>
    start(async () => {
      const r = await fn();
      setMsg(r.error ? { tone: "red", text: r.error } : { tone: "green", text: ok(r) });
    });
  return (
    <div className="space-y-3">
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <div className="flex flex-wrap items-center gap-2">
        <a href={`/invoices/${id}/pdf`} target="_blank" rel="noreferrer" className={buttonClass("secondary")}>
          <Download className="h-4 w-4" /> PDF
        </a>
        {canFinance && status === "draft" && (
          <>
            <Link href={`/invoices/${id}/edit`} className={buttonClass("secondary")}><Pencil className="h-4 w-4" /> Edit</Link>
            <Button
              variant="success"
              disabled={pending}
              onClick={() => {
                if (confirm("Issue this invoice? It gets the next number in the series and can no longer be edited (only cancelled).")) run(() => issueInvoice(id), (r) => `Issued as ${r.number}.`);
              }}
            >
              Issue invoice
            </Button>
          </>
        )}
        {canFinance && (status === "issued" || status === "sent") && (
          <div className="flex flex-wrap items-center gap-2">
            <Input type="date" aria-label="Date sent" value={sentDate} onChange={(e) => setSentDate(e.target.value)} className="h-10 w-40" />
            <Button variant="secondary" disabled={pending} onClick={() => run(() => markInvoiceSent(id, sentDate), () => "Marked as sent.")}>
              <Send className="h-4 w-4" /> {status === "sent" ? "Update sent date" : "Mark as sent"}
            </Button>
          </div>
        )}
        {canFinance && status !== "cancelled" && (
          <Button
            variant="ghost"
            className="text-red-600"
            disabled={pending}
            onClick={() => {
              const reason = prompt(status === "draft" ? "Why discard this draft?" : "Why cancel this invoice? Its number stays used, and you can issue a new invoice instead.");
              if (reason) run(() => cancelInvoice(id, reason), () => "Cancelled.");
            }}
          >
            {status === "draft" ? "Discard draft" : "Cancel invoice"}
          </Button>
        )}
      </div>
    </div>
  );
}
