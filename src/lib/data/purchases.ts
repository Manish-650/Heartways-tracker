import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Purchase } from "@/lib/types";

export async function loadItemForPurchase(supabase: SupabaseClient, itemId: string) {
  const { data: item } = await supabase.from("order_items").select("id, product_id, product_name, quantity, order_id, order:orders(id, order_no)").eq("id", itemId).maybeSingle();
  if (!item) return null;
  // Other order lines for the same catalogue product → their purchases are the price history.
  const { data: siblings } = item.product_id
    ? await supabase.from("order_items").select("id").eq("product_id", item.product_id).neq("id", itemId)
    : { data: [] as { id: string }[] };
  const sibIds = (siblings ?? []).map((s) => s.id);
  const [{ data: purchases }, { data: suppliers }, { data: hist }] = await Promise.all([
    supabase.from("purchases").select("*").eq("order_item_id", itemId).order("purchase_date"),
    supabase.from("suppliers").select("id, name, marketplace").is("archived_at", null).order("name"),
    sibIds.length
      ? supabase.from("purchases").select("*, order_item:order_items(order:orders(order_no))").in("order_item_id", sibIds).neq("status", "cancelled").order("purchase_date", { ascending: false }).limit(5)
      : Promise.resolve({ data: [] }),
  ]);
  const history = ((hist ?? []) as (Purchase & { order_item: { order: { order_no: string } } })[]).map((h) => ({ ...h, order_no: h.order_item?.order?.order_no ?? "" }));
  return {
    item: item as unknown as { id: string; product_name: string; quantity: string; order_id: string; order: { id: string; order_no: string } },
    purchases: (purchases ?? []) as Purchase[],
    suppliers: suppliers ?? [],
    history,
  };
}
