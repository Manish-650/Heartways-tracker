import Link from "next/link";
import { Money } from "@/components/money";
import { PaymentStatusBadge } from "@/components/status";
import { Badge, buttonClass, Card, EmptyState, PageHeader, Select, StatCard, Table, Td, Th } from "@/components/ui";
import type { InvoiceRecord } from "@/lib/data/invoices";
import { formatINR, sum } from "@/lib/finance/money";
import { paymentSummary } from "@/lib/finance/status";
import { createClient } from "@/lib/supabase/server";
import { formatDate, todayISO } from "@/lib/utils";

export const metadata = { title: "Sales & invoices" };

type Row = InvoiceRecord & { order: { order_no: string } };

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ status?: string; kind?: string; client?: string; from?: string; to?: string; q?: string }> }) {
  const sp = await searchParams;
  const supabase = await createClient();
  let q = supabase.from("invoices").select("*, order:orders(order_no)").order("invoice_date", { ascending: false }).order("seq", { ascending: false }).limit(500);
  if (sp.status) q = q.eq("status", sp.status);
  if (sp.kind) q = q.eq("kind", sp.kind);
  if (sp.client) q = q.eq("client_id", sp.client);
  if (sp.from) q = q.gte("invoice_date", sp.from);
  if (sp.to) q = q.lte("invoice_date", sp.to);
  if (sp.q) q = q.ilike("invoice_no", `%${sp.q.replace(/[%,()]/g, "")}%`);
  const [{ data }, { data: clients }] = await Promise.all([q, supabase.from("clients").select("id, company_name").order("company_name")]);
  const rows = (data ?? []) as Row[];
  const ids = rows.map((r) => r.id);
  const { data: pays } = ids.length ? await supabase.from("payments").select("invoice_id, amount").in("invoice_id", ids) : { data: [] as { invoice_id: string; amount: string }[] };
  const today = todayISO();
  const ps = new Map(rows.map((r) => [r.id, paymentSummary(r.total, (pays ?? []).filter((p) => p.invoice_id === r.id), r.due_date, today, r.advance_inr)]));
  const tax = rows.filter((r) => r.kind === "tax_invoice" && (r.status === "issued" || r.status === "sent"));

  return (
    <>
      <PageHeader title="Sales & invoices" description="Create invoices from an order's page. Dated by invoice date." />
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Invoiced (incl. GST)" value={formatINR(sum(tax.map((r) => r.total)))} sub={`${tax.length} tax invoice${tax.length === 1 ? "" : "s"} shown`} />
        <StatCard label="Sales (ex-GST)" value={formatINR(sum(tax.map((r) => r.taxable_amount)))} />
        <StatCard label="GST charged" value={formatINR(sum(tax.map((r) => Number(r.cgst) + Number(r.sgst) + Number(r.igst))))} sub="owed to the government" />
        <StatCard label="Outstanding" value={formatINR(sum(tax.map((r) => ps.get(r.id)!.balance)))} tone="orange" />
      </div>
      <form className="mb-4 grid gap-2 sm:flex sm:flex-wrap sm:items-end">
        <input name="q" defaultValue={sp.q} placeholder="Invoice number" className="h-10 rounded-lg border border-slate-300 px-3 text-sm sm:w-40" />
        <Select name="kind" defaultValue={sp.kind ?? ""} className="sm:w-40"><option value="">All types</option><option value="tax_invoice">Tax invoices</option><option value="proforma">Proformas</option></Select>
        <Select name="status" defaultValue={sp.status ?? ""} className="sm:w-40"><option value="">All statuses</option><option value="draft">Draft</option><option value="issued">Issued</option><option value="sent">Sent</option><option value="cancelled">Cancelled</option></Select>
        <Select name="client" defaultValue={sp.client ?? ""} className="sm:w-52"><option value="">All clients</option>{(clients ?? []).map((c) => <option key={c.id} value={c.id}>{c.company_name}</option>)}</Select>
        <label className="text-xs text-slate-500">From<input type="date" name="from" defaultValue={sp.from} className="ml-1 h-10 rounded-lg border border-slate-300 px-2 text-sm" /></label>
        <label className="text-xs text-slate-500">To<input type="date" name="to" defaultValue={sp.to} className="ml-1 h-10 rounded-lg border border-slate-300 px-2 text-sm" /></label>
        <button className={buttonClass("secondary")}>Filter</button>
      </form>
      <Card>
        {rows.length === 0 ? (
          <EmptyState title="No invoices found" body="Open an order and choose “Create invoice”." action={<Link href="/orders" className={buttonClass()}>Go to orders</Link>} />
        ) : (
          <Table>
            <thead><tr><Th>Invoice</Th><Th className="hidden md:table-cell">Client</Th><Th className="hidden sm:table-cell text-right">Taxable</Th><Th className="hidden lg:table-cell text-right">GST</Th><Th className="text-right">Total</Th><Th>Status</Th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const p = ps.get(r.id)!;
                return (
                  <tr key={r.id} className={r.status === "cancelled" ? "opacity-50" : "hover:bg-slate-50"}>
                    <Td>
                      <Link href={`/invoices/${r.id}`} className="font-medium text-navy-800 hover:underline">{r.invoice_no ?? "Draft"}</Link>
                      <div className="text-xs text-slate-500">{formatDate(r.invoice_date)} · {r.order?.order_no}{r.kind === "proforma" && " · proforma"}</div>
                    </Td>
                    <Td className="hidden md:table-cell">{r.buyer_snapshot?.name}</Td>
                    <Td className="hidden sm:table-cell text-right"><Money value={r.taxable_amount} /></Td>
                    <Td className="hidden lg:table-cell text-right"><Money value={Number(r.cgst) + Number(r.sgst) + Number(r.igst)} /></Td>
                    <Td className="text-right"><Money value={r.total} /></Td>
                    <Td>
                      {r.status === "draft" ? <Badge>Draft</Badge> : r.status === "cancelled" ? <Badge tone="red">Cancelled</Badge> : r.kind === "proforma" ? <Badge tone="orange">Proforma</Badge> : <PaymentStatusBadge status={p.status} />}
                      {r.status === "issued" && <div className="mt-1 text-[11px] text-amber-700">not sent yet</div>}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
