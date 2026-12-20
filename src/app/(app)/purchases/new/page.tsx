import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { loadItemForPurchase } from "@/lib/data/purchases";
import { d, sum } from "@/lib/finance/money";
import { createClient } from "@/lib/supabase/server";
import { todayISO } from "@/lib/utils";
import { ItemContext } from "../item-context";
import { PurchaseForm } from "../purchase-form";

export const metadata = { title: "Record purchase" };

export default async function NewPurchase({ searchParams }: { searchParams: Promise<{ item?: string }> }) {
  const { item: itemId } = await searchParams;
  if (!itemId) notFound();
  const supabase = await createClient();
  const ctx = await loadItemForPurchase(supabase, itemId);
  if (!ctx) notFound();
  const bought = sum(ctx.purchases.filter((p) => p.status !== "cancelled").map((p) => p.quantity));
  const remaining = d(ctx.item.quantity).minus(bought);
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Record purchase" description="Add one entry per purchase. Buying in several batches is fine." />
      <ItemContext item={ctx.item} purchases={ctx.purchases} history={ctx.history} />
      <PurchaseForm
        itemId={ctx.item.id}
        backHref={`/orders/${ctx.item.order_id}`}
        suppliers={ctx.suppliers}
        defaultQty={remaining.gt(0) ? remaining.toString() : "1"}
        today={todayISO()}
      />
    </div>
  );
}
