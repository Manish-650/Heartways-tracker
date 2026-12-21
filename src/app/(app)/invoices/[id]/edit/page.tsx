import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { getSettings } from "@/lib/data/settings";
import type { InvoiceLineRecord, InvoiceRecord } from "@/lib/data/invoices";
import { d } from "@/lib/finance/money";
import { createClient } from "@/lib/supabase/server";
import { InvoiceForm } from "../../invoice-form";

export const metadata = { title: "Edit invoice" };

export default async function EditInvoice({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const [{ data }, { data: lineRows }, settings] = await Promise.all([
    supabase.from("invoices").select("*, order:orders(order_no)").eq("id", id).maybeSingle(),
    supabase.from("invoice_lines").select("*").eq("invoice_id", id).order("line_no"),
    getSettings(supabase),
  ]);
  if (!data) notFound();
  const inv = data as InvoiceRecord & { order: { order_no: string } };
  if (inv.status !== "draft") redirect(`/invoices/${id}`);
  const lines = (lineRows ?? []) as InvoiceLineRecord[];
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Edit draft invoice" />
      <InvoiceForm
        invoiceId={inv.id}
        orderId={inv.order_id}
        orderNo={inv.order.order_no}
        clientName={inv.buyer_snapshot.name ?? ""}
        sellerStateCode={settings.state_code}
        defaultGstRate={String(Number(settings.default_gst_rate))}
        initial={{
          kind: inv.kind,
          invoice_date: inv.invoice_date,
          date_of_supply: inv.date_of_supply ?? "",
          due_date: inv.due_date ?? "",
          place_of_supply: inv.place_of_supply,
          place_of_supply_state_code: inv.place_of_supply_state_code,
          tax_type: inv.tax_type,
          reverse_charge: inv.reverse_charge,
          transport_mode: inv.transport_mode,
          vehicle_no: inv.vehicle_no,
          freight_inr: d(inv.freight_inr).toString(),
          freight_taxable: inv.freight_taxable,
          advance_inr: d(inv.advance_inr).toString(),
          payment_terms: inv.payment_terms,
          terms: inv.terms,
          notes: inv.notes,
          ship_to_billing: JSON.stringify(inv.buyer_snapshot) === JSON.stringify(inv.consignee_snapshot),
        }}
        initialLines={lines.map((l) => ({
          order_item_id: l.order_item_id,
          description: l.description,
          hsn_code: l.hsn_code,
          uom: l.uom,
          quantity: d(l.quantity).toString(),
          rate: d(l.rate).toFixed(2),
          discount: d(l.discount).toString(),
          gst_rate: d(l.gst_rate).toString(),
        }))}
      />
    </div>
  );
}
