import Link from "next/link";
import { notFound } from "next/navigation";
import { InvoiceDocument } from "@/components/invoice-document";
import { PaymentHistory, RecordPaymentForm, type PaymentRow } from "@/components/payment-panel";
import { PaymentStatusBadge } from "@/components/status";
import { Alert, Badge, Card, CardBody, CardHeader, PageHeader, StatCard } from "@/components/ui";
import { can, requireMember } from "@/lib/auth";
import type { InvoiceLineRecord, InvoiceRecord } from "@/lib/data/invoices";
import { formatINR } from "@/lib/finance/money";
import { paymentSummary } from "@/lib/finance/status";
import { buildInvoiceView } from "@/lib/invoice-view";
import { createClient } from "@/lib/supabase/server";
import { formatDate, todayISO } from "@/lib/utils";
import { InvoiceActions } from "./invoice-actions";

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const profile = await requireMember();
  const { id } = await params;
  const supabase = await createClient();
  const [{ data }, { data: lines }, { data: pays }] = await Promise.all([
    supabase.from("invoices").select("*, order:orders(id, order_no)").eq("id", id).maybeSingle(),
    supabase.from("invoice_lines").select("*").eq("invoice_id", id).order("line_no"),
    supabase.from("payments").select("*").eq("invoice_id", id).order("payment_date").order("created_at"),
  ]);
  if (!data) notFound();
  const inv = data as InvoiceRecord & { order: { id: string; order_no: string } };
  const v = buildInvoiceView(inv, (lines ?? []) as InvoiceLineRecord[]);
  const payments = (pays ?? []) as PaymentRow[];
  const today = todayISO();
  const ps = paymentSummary(inv.total, payments, inv.due_date, today, inv.advance_inr);
  const live = inv.status === "issued" || inv.status === "sent";
  const canFinance = can(profile, "finance");
  const statusBadge = { draft: <Badge>Draft</Badge>, issued: <Badge tone="navy">Issued · not sent</Badge>, sent: <Badge tone="blue">Sent {inv.sent_at ? formatDate(inv.sent_at) : ""}</Badge>, cancelled: <Badge tone="red">Cancelled</Badge> }[inv.status];

  return (
    <>
      <PageHeader
        title={inv.invoice_no ?? `Draft ${inv.kind === "proforma" ? "proforma" : "invoice"}`}
        description={`${inv.buyer_snapshot.name} · ${formatDate(inv.invoice_date)}`}
        actions={<Link href={`/orders/${inv.order.id}`} className="self-center text-sm text-navy-700 underline">Order {inv.order.order_no}</Link>}
      />
      <div className="mb-5 grid items-start gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardBody className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {statusBadge}
              {inv.kind === "proforma" && <Badge tone="orange">Proforma: not a tax invoice, not counted as a sale</Badge>}
              {inv.imported && <Badge>Imported{inv.source_file ? ` from ${inv.source_file}` : ""}</Badge>}
              {live && inv.kind === "tax_invoice" && <PaymentStatusBadge status={ps.status} />}
            </div>
            {inv.status === "cancelled" && inv.cancel_reason && <Alert tone="red">Cancelled: {inv.cancel_reason}</Alert>}
            <InvoiceActions id={inv.id} status={inv.status} canFinance={canFinance} today={today} />
          </CardBody>
        </Card>
        {live && (
          <div className="grid grid-cols-2 gap-3">
            <StatCard label={ps.advance.gt(0) ? "Payable (after advance)" : "Invoice total"} value={formatINR(ps.payable)} />
            <StatCard label="Received" value={formatINR(ps.received)} tone="green" />
            <StatCard label="Balance" value={formatINR(ps.balance)} tone={ps.balance.gt(0) ? (ps.status === "overdue" ? "red" : "orange") : "neutral"} sub={inv.due_date ? `due ${formatDate(inv.due_date)}` : undefined} />
            <StatCard label="GST in this invoice" value={formatINR(Number(inv.cgst) + Number(inv.sgst) + Number(inv.igst))} sub="owed to the government" />
          </div>
        )}
      </div>

      {live && (
        <Card className="mb-5">
          <CardHeader title={inv.kind === "proforma" ? "Advance payments on this proforma" : "Payments"} description="Payments can't be edited or deleted. Use Reverse to undo one." />
          <CardBody className="space-y-4">
            <PaymentHistory rows={payments} canFinance={canFinance} />
            {canFinance && (ps.balance.gt(0) || inv.kind === "proforma") && <RecordPaymentForm invoiceId={inv.id} balance={inv.kind === "proforma" ? "" : ps.balance.toFixed(2)} today={today} />}
          </CardBody>
        </Card>
      )}

      <Card className="overflow-hidden p-3 sm:p-5">
        <InvoiceDocument v={v} />
      </Card>
    </>
  );
}
