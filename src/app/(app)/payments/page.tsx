import Link from "next/link";
import { Money } from "@/components/money";
import { PaymentStatusBadge } from "@/components/status";
import { Badge, buttonClass, Card, CardHeader, EmptyState, PageHeader, Select, StatCard, Table, Td, Th } from "@/components/ui";
import type { InvoiceRecord } from "@/lib/data/invoices";
import { d, formatINR, sum } from "@/lib/finance/money";
import { paymentSummary } from "@/lib/finance/status";
import { createClient } from "@/lib/supabase/server";
import { formatDate, todayISO } from "@/lib/utils";

export const metadata = { title: "Payments" };

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<{ show?: string; from?: string; to?: string }> }) {
  const sp = await searchParams;
  const show = sp.show ?? "open";
  const supabase = await createClient();
  const [{ data: invs }, { data: recent }] = await Promise.all([
    supabase.from("invoices").select("*").in("status", ["issued", "sent"]).eq("kind", "tax_invoice").order("invoice_date"),
    (() => {
      let q = supabase.from("payments").select("*, invoice:invoices(id, invoice_no, kind, buyer_snapshot)").order("payment_date", { ascending: false }).limit(200);
      if (sp.from) q = q.gte("payment_date", sp.from);
      if (sp.to) q = q.lte("payment_date", sp.to);
      return q;
    })(),
  ]);
  const rows = (invs ?? []) as InvoiceRecord[];
  const ids = rows.map((r) => r.id);
  const { data: pays } = ids.length ? await supabase.from("payments").select("invoice_id, amount").in("invoice_id", ids) : { data: [] as { invoice_id: string; amount: string }[] };
  const today = todayISO();
  const withPs = rows.map((r) => ({ r, p: paymentSummary(r.total, (pays ?? []).filter((x) => x.invoice_id === r.id), r.due_date, today, r.advance_inr) }));
  const open = withPs.filter((x) => x.p.balance.gt(0));
  const overdue = open.filter((x) => x.p.status === "overdue");
  const list = show === "all" ? withPs : show === "overdue" ? overdue : open;
  const received = (recent ?? []) as { id: string; payment_date: string; amount: string; kind: string; method: string; reference: string; invoice: { id: string; invoice_no: string; kind: string; buyer_snapshot: { name: string } } }[];

  return (
    <>
      <PageHeader title="Payments" description="What's owed on tax invoices, and money received (by payment date)." />
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Outstanding" value={formatINR(sum(open.map((x) => x.p.balance)))} tone={open.length ? "orange" : "neutral"} sub={`${open.length} invoice${open.length === 1 ? "" : "s"}`} />
        <StatCard label="Overdue" value={formatINR(sum(overdue.map((x) => x.p.balance)))} tone={overdue.length ? "red" : "neutral"} sub={`${overdue.length} past due date`} />
        <StatCard label="Received (shown below)" value={formatINR(sum(received.map((x) => x.amount)))} tone="green" sub={sp.from || sp.to ? "in the chosen dates" : "latest 200 entries"} />
        <StatCard label="Fully paid invoices" value={String(withPs.length - open.length)} />
      </div>

      <Card className="mb-5">
        <CardHeader
          title="Invoices"
          action={
            <form className="flex gap-2">
              <Select name="show" defaultValue={show} className="h-9 w-44"><option value="open">Unpaid / part-paid</option><option value="overdue">Overdue only</option><option value="all">All issued</option></Select>
              <button className={buttonClass("secondary", "sm")}>Show</button>
            </form>
          }
        />
        {list.length === 0 ? (
          <EmptyState title={show === "open" ? "Nothing outstanding" : "No invoices"} body={show === "open" ? "Every issued invoice is fully paid." : undefined} />
        ) : (
          <Table>
            <thead><tr><Th>Invoice</Th><Th className="hidden md:table-cell text-right">Ex-GST</Th><Th className="hidden md:table-cell text-right">GST</Th><Th className="text-right">Payable</Th><Th className="hidden sm:table-cell text-right">Received</Th><Th className="text-right">Balance</Th><Th>Status</Th></tr></thead>
            <tbody>
              {list.map(({ r, p }) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <Td>
                    <Link href={`/invoices/${r.id}`} className="font-medium text-navy-800 hover:underline">{r.invoice_no}</Link>
                    <div className="text-xs text-slate-500">{r.buyer_snapshot.name} · {formatDate(r.invoice_date)}{r.due_date && ` · due ${formatDate(r.due_date)}`}</div>
                  </Td>
                  <Td className="hidden md:table-cell text-right"><Money value={r.taxable_amount} /></Td>
                  <Td className="hidden md:table-cell text-right"><Money value={d(r.cgst).plus(r.sgst).plus(r.igst)} /></Td>
                  <Td className="text-right"><Money value={p.payable} />{p.advance.gt(0) && <div className="text-[11px] text-slate-500">after {formatINR(p.advance)} advance</div>}</Td>
                  <Td className="hidden sm:table-cell text-right"><Money value={p.received} /></Td>
                  <Td className="text-right font-medium"><Money value={p.balance} /></Td>
                  <Td><PaymentStatusBadge status={p.status} /></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Card>
        <CardHeader
          title="Money received"
          action={
            <form className="flex flex-wrap items-center gap-2">
              <input type="date" name="from" defaultValue={sp.from} aria-label="From" className="h-9 rounded-lg border border-slate-300 px-2 text-sm" />
              <input type="date" name="to" defaultValue={sp.to} aria-label="To" className="h-9 rounded-lg border border-slate-300 px-2 text-sm" />
              <input type="hidden" name="show" value={show} />
              <button className={buttonClass("secondary", "sm")}>Filter</button>
            </form>
          }
        />
        {received.length === 0 ? (
          <EmptyState title="No payments recorded" body="Record a payment from the invoice's page." />
        ) : (
          <Table>
            <thead><tr><Th>Date</Th><Th>Invoice</Th><Th className="hidden sm:table-cell">Method</Th><Th className="text-right">Amount</Th></tr></thead>
            <tbody>
              {received.map((x) => (
                <tr key={x.id}>
                  <Td className="whitespace-nowrap">{formatDate(x.payment_date)}</Td>
                  <Td><Link href={`/invoices/${x.invoice.id}`} className="text-navy-700 underline">{x.invoice.invoice_no}</Link>{x.invoice.kind === "proforma" && <Badge className="ml-1" tone="orange">advance</Badge>}<div className="text-xs text-slate-500">{x.invoice.buyer_snapshot?.name}</div></Td>
                  <Td className="hidden sm:table-cell">{x.kind === "reversal" ? <Badge tone="red">Reversal</Badge> : x.method}{x.reference && <div className="text-xs text-slate-500">{x.reference}</div>}</Td>
                  <Td className="text-right"><Money value={x.amount} /></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
