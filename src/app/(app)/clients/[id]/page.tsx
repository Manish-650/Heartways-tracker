import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil } from "lucide-react";
import { Money } from "@/components/money";
import { OrderStatusBadge, PaymentStatusBadge, ProfitCell } from "@/components/status";
import { Badge, buttonClass, Card, CardBody, CardHeader, EmptyState, PageHeader, StatCard, Table, Td, Th } from "@/components/ui";
import { loadOrderFinancials } from "@/lib/data/financials";
import { STATE_CODES } from "@/lib/finance/gst";
import { formatINR, sum } from "@/lib/finance/money";
import { createClient } from "@/lib/supabase/server";
import type { Client, Order } from "@/lib/types";
import { formatDate } from "@/lib/utils";
import { ArchiveButton } from "./archive-button";

export default async function ClientProfile({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase.from("clients").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  const client = data as Client;
  const { data: ordersData } = await supabase.from("orders").select("*").eq("client_id", id).order("order_date", { ascending: false });
  const fin = await loadOrderFinancials(supabase, (ordersData ?? []) as Order[]);
  const live = fin.filter((f) => f.order.status !== "cancelled");

  const totalSales = sum(live.map((f) => f.profit.sellingValue));
  const totalProfit = sum(live.filter((f) => !f.costsExcluded).map((f) => f.profit.grossProfit));
  const noCosts = live.filter((f) => f.costsExcluded).length;
  const received = sum(live.map((f) => f.received));
  const outstanding = sum(live.map((f) => f.outstanding));
  const anyEstimated = live.some((f) => !f.costsExcluded && f.profit.basis === "estimated");
  const invoices = fin.flatMap((f) => f.invoices.map((i) => ({ ...i, order_no: f.order.order_no })));

  return (
    <>
      <PageHeader
        title={client.company_name}
        description={`${client.code} · Invoice series ${client.invoice_series}${client.archived_at ? " · Archived" : ""}`}
        actions={
          <>
            <ArchiveButton id={client.id} archived={Boolean(client.archived_at)} />
            <Link href={`/clients/${client.id}/edit`} className={buttonClass("secondary")}>
              <Pencil className="h-4 w-4" /> Edit
            </Link>
          </>
        }
      />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="Total orders" value={String(fin.length)} />
        <StatCard label="Sales (ex-GST)" value={formatINR(totalSales)} />
        <StatCard label="Gross profit" value={formatINR(totalProfit)} tone={totalProfit.isNegative() ? "red" : "green"} sub={[anyEstimated && "includes estimates", noCosts && `${noCosts} without costs left out`].filter(Boolean).join(" · ") || undefined} />
        <StatCard label="Payments received" value={formatINR(received)} tone="green" />
        <StatCard label="Outstanding" value={formatINR(outstanding)} tone={outstanding.gt(0) ? "orange" : "neutral"} />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader title="Details" />
          <CardBody className="space-y-3 text-sm">
            <Detail label="Contact" value={client.contact_person} />
            <Detail label="Phone" value={client.phone} />
            <Detail label="Email" value={client.email} />
            <Detail label="GSTIN" value={client.gstin} mono />
            <Detail label="State" value={client.state_code ? `${client.state || STATE_CODES[client.state_code]} (${client.state_code})` : client.state} />
            <Detail label="Billing address" value={client.billing_address} />
            {client.shipping_address && client.shipping_address !== client.billing_address && <Detail label="Shipping address" value={client.shipping_address} />}
            <Detail label="Payment terms" value={[client.payment_terms, client.payment_terms_days != null ? `${client.payment_terms_days} days` : ""].filter(Boolean).join(" · ")} />
            {client.notes && <Detail label="Notes" value={client.notes} />}
          </CardBody>
        </Card>

        <div className="space-y-5 lg:col-span-2">
          <Card>
            <CardHeader title="Order history" action={<Link href={`/orders/new?client=${client.id}`} className={buttonClass("secondary", "sm")}>New order</Link>} />
            {fin.length === 0 ? (
              <EmptyState title="No orders yet" />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Order</Th>
                    <Th>Status</Th>
                    <Th className="text-right">Sales</Th>
                    <Th className="text-right">Profit</Th>
                  </tr>
                </thead>
                <tbody>
                  {fin.map((f) => (
                    <tr key={f.order.id}>
                      <Td>
                        <Link href={`/orders/${f.order.id}`} className="font-medium text-navy-800 hover:underline">{f.order.order_no}</Link>
                        <div className="text-xs text-slate-500">{formatDate(f.order.order_date)}</div>
                      </Td>
                      <Td><OrderStatusBadge status={f.order.status} /></Td>
                      <Td className="text-right"><Money value={f.profit.sellingValue} /></Td>
                      <Td className="text-right">
                        <ProfitCell excluded={f.costsExcluded} value={f.profit.grossProfit} basis={f.profit.basis} />
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
          <Card>
            <CardHeader title="Invoice history" />
            {invoices.length === 0 ? (
              <EmptyState title="No invoices yet" body="Create one from an order page." />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Invoice</Th>
                    <Th>Order</Th>
                    <Th className="text-right">Total</Th>
                    <Th>Payment</Th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((i) => (
                    <tr key={i.id}>
                      <Td><Link href={`/invoices/${i.id}`} className="font-medium text-navy-800 hover:underline">{i.invoice_no ?? "Draft"}</Link><div className="text-xs text-slate-500">{formatDate(i.invoice_date)}{i.kind === "proforma" && " · proforma"}</div></Td>
                      <Td>{i.order_no}</Td>
                      <Td className="text-right"><Money value={i.total} /></Td>
                      <Td>{i.status === "cancelled" ? <Badge tone="red">Cancelled</Badge> : i.status === "draft" ? <Badge>Draft</Badge> : i.kind === "proforma" ? <Badge tone="orange">Proforma</Badge> : <PaymentStatusBadge status={i.payment.status} />}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

function Detail({ label, value, mono }: { label: string; value: string | null | undefined; mono?: boolean }) {
  return (
    <div>
      <p className="text-xs text-slate-500">{label}</p>
      <p className={mono ? "font-mono text-xs" : "whitespace-pre-line text-slate-800"}>{value || "—"}</p>
    </div>
  );
}
