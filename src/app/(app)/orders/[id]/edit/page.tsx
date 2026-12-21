import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { loadProductSummaries } from "@/lib/data/products";
import { getSettings } from "@/lib/data/settings";
import { createClient } from "@/lib/supabase/server";
import type { Order, OrderItem } from "@/lib/types";
import { todayISO } from "@/lib/utils";
import { OrderForm } from "../../order-form";

export const metadata = { title: "Edit order" };

export default async function EditOrder({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const [{ data: order }, { data: items }, settings, { data: clients }, products] = await Promise.all([
    supabase.from("orders").select("*").eq("id", id).maybeSingle(),
    supabase.from("order_items").select("*").eq("order_id", id).order("line_no"),
    getSettings(supabase),
    supabase.from("clients").select("id, company_name, state_code, invoice_series").order("company_name"),
    loadProductSummaries(supabase),
  ]);
  if (!order) notFound();
  const catalogue = products
    .filter((p) => !p.archived_at)
    .map((p) => ({ id: p.id, name: p.name, hsn_code: p.hsn_code ?? "", uom: p.uom, unit_weight_kg: p.unit_weight_kg, url: p.url ?? "", lastPrice: p.lastPrice?.toFixed(2) ?? null }));
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title={`Edit ${order.order_no}`} />
      <OrderForm
        clients={clients ?? []}
        companyStateCode={settings.state_code}
        defaultGstRate={settings.default_gst_rate}
        catalogue={catalogue}
        order={order as Order}
        items={(items ?? []) as OrderItem[]}
        today={todayISO()}
      />
    </div>
  );
}
