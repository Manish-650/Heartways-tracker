import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sum } from "@/lib/finance/money";
import type { Candidate } from "@/app/(app)/logistics/shipment-form";

/** Products that can go into a shipment: everything in open orders, plus whatever this shipment already holds. */
export async function loadCandidates(supabase: SupabaseClient, shipmentId?: string): Promise<Candidate[]> {
  const { data: openOrders } = await supabase.from("orders").select("id, order_no, client:clients(company_name)").not("status", "in", "(cancelled,completed)").order("order_date");
  let orderIds = (openOrders ?? []).map((o) => o.id);
  let currentItemIds: string[] = [];
  if (shipmentId) {
    const { data: cur } = await supabase.from("shipment_items").select("order_item_id, order_item:order_items(order_id)").eq("shipment_id", shipmentId);
    currentItemIds = (cur ?? []).map((c) => c.order_item_id);
    const extra = (cur ?? []).map((c) => (c.order_item as unknown as { order_id: string }).order_id);
    orderIds = [...new Set([...orderIds, ...extra])];
  }
  if (!orderIds.length) return [];
  const [{ data: orders }, { data: items }] = await Promise.all([
    supabase.from("orders").select("id, order_no, client:clients(company_name)").in("id", orderIds),
    supabase.from("order_items").select("id, order_id, product_name, quantity, unit_weight_kg, line_no").in("order_id", orderIds).order("line_no"),
  ]);
  const ids = (items ?? []).map((i) => i.id);
  const [{ data: purchases }, { data: shipped }] = await Promise.all([
    supabase.from("purchases").select("order_item_id, quantity, status").in("order_item_id", ids),
    supabase.from("shipment_items").select("order_item_id, quantity, shipment_id").in("order_item_id", ids),
  ]);
  return (items ?? []).map((i) => {
    const o = (orders ?? []).find((x) => x.id === i.order_id) as unknown as { order_no: string; client: { company_name: string } };
    return {
      order_item_id: i.id,
      order_id: i.order_id,
      order_no: o?.order_no ?? "",
      client: o?.client?.company_name ?? "",
      product_name: i.product_name,
      required: i.quantity,
      purchased: sum((purchases ?? []).filter((p) => p.order_item_id === i.id && p.status !== "cancelled").map((p) => p.quantity)).toString(),
      shippedElsewhere: sum((shipped ?? []).filter((s) => s.order_item_id === i.id && s.shipment_id !== shipmentId).map((s) => s.quantity)).toString(),
      unit_weight_kg: i.unit_weight_kg,
    };
  }).filter((c) => currentItemIds.includes(c.order_item_id) || orderIds.includes(c.order_id));
}
