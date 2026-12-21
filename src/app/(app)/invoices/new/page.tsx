import { notFound } from "next/navigation";
import { Alert, PageHeader } from "@/components/ui";
import { can, requireMember } from "@/lib/auth";
import { loadInvoiceDefaults } from "@/lib/data/invoices";
import { createClient } from "@/lib/supabase/server";
import { InvoiceForm } from "../invoice-form";

export const metadata = { title: "New invoice" };

export default async function NewInvoice({ searchParams }: { searchParams: Promise<{ order?: string; kind?: string }> }) {
  const profile = await requireMember();
  const { order, kind } = await searchParams;
  if (!order) notFound();
  if (!can(profile, "finance")) return <Alert tone="red">You don&apos;t have permission to create invoices.</Alert>;
  const supabase = await createClient();
  const k = kind === "proforma" ? "proforma" : "tax_invoice";
  const data = await loadInvoiceDefaults(supabase, order, k);
  if (!data) notFound();
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title={k === "proforma" ? "New proforma invoice" : "New invoice"} />
      {data.lines.length === 0 && (
        <div className="mb-4"><Alert>Every product on this order has already been invoiced. Add a line by hand if you need to bill something else.</Alert></div>
      )}
      {(!data.settings.gstin || !data.settings.bank_account_no) && (
        <div className="mb-4"><Alert>Your GSTIN or bank account number isn&apos;t in Settings yet. You can save a draft, but you can&apos;t issue it until they&apos;re filled in.</Alert></div>
      )}
      <InvoiceForm
        invoiceId={null}
        orderId={data.order.id}
        orderNo={data.order.order_no}
        clientName={data.client.company_name}
        sellerStateCode={data.settings.state_code}
        defaultGstRate={String(Number(data.settings.default_gst_rate))}
        initial={data.defaults}
        initialLines={data.lines.length ? data.lines : [{ order_item_id: null, description: "", hsn_code: "", uom: "Nos", quantity: "1", rate: "0", discount: "0", gst_rate: String(Number(data.settings.default_gst_rate)) }]}
      />
    </div>
  );
}
