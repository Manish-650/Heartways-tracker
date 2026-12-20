import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { loadItemForPurchase } from "@/lib/data/purchases";
import { createClient } from "@/lib/supabase/server";
import type { Purchase } from "@/lib/types";
import { todayISO } from "@/lib/utils";
import { ItemContext } from "../item-context";
import { PurchaseForm } from "../purchase-form";

export const metadata = { title: "Edit purchase" };

export default async function EditPurchase({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase.from("purchases").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  const p = data as Purchase;
  const ctx = await loadItemForPurchase(supabase, p.order_item_id);
  if (!ctx) notFound();
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Edit purchase" description="Changes are kept in the audit log." />
      <ItemContext item={ctx.item} purchases={ctx.purchases} history={ctx.history} />
      <PurchaseForm itemId={ctx.item.id} backHref={`/orders/${ctx.item.order_id}`} suppliers={ctx.suppliers} purchase={p} defaultQty="1" today={todayISO()} />
    </div>
  );
}
