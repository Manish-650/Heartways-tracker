import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { allocateByWeight } from "@/lib/finance/allocation";
import { d, sum } from "@/lib/finance/money";
import { orderProfit, type ItemCostInput, type OrderProfit } from "@/lib/finance/profit";
import { deriveOrderStatus, paymentSummary, type OrderStatus, type PaymentSummary } from "@/lib/finance/status";
import type { Order, OrderItem, Purchase, Shipment, ShipmentItem } from "@/lib/types";
import { todayISO } from "@/lib/utils";

export interface InvoiceRow {
  id: string;
  invoice_no: string | null;
  order_id: string;
  client_id: string;
  invoice_date: string;
  due_date: string | null;
  status: "draft" | "issued" | "sent" | "cancelled";
  taxable_amount: string;
  cgst: string;
  sgst: string;
  igst: string;
  total: string;
}

export interface OrderFinancials {
  order: Order;
  items: OrderItem[];
  purchases: Purchase[];
  profit: OrderProfit;
  /** Logistics that could not be split because a product weight is missing. */
  unallocatedLogistics: string;
  allocationWarnings: string[];
  invoices: (InvoiceRow & { payment: PaymentSummary })[];
  invoicedTotal: string;
  received: string;
  outstanding: string;
  suggestedStatus: OrderStatus;
}

/**
 * Load everything needed to compute profit for a set of orders, and run it through the tested finance engine.
 * Logistics: finalised shipments use their stored allocation; draft shipments are allocated on the fly
 * (estimate) and marked as not final.
 */
export async function loadOrderFinancials(supabase: SupabaseClient, orders: Order[]): Promise<OrderFinancials[]> {
  if (orders.length === 0) return [];
  const orderIds = orders.map((o) => o.id);

  const { data: itemsData } = await supabase.from("order_items").select("*").in("order_id", orderIds).order("line_no");
  const items = (itemsData ?? []) as OrderItem[];
  const itemIds = items.map((i) => i.id);

  const [purchasesRes, shipItemsRes, overheadsRes, invoicesRes] = await Promise.all([
    itemIds.length ? supabase.from("purchases").select("*").in("order_item_id", itemIds) : Promise.resolve({ data: [] }),
    itemIds.length ? supabase.from("shipment_items").select("*").in("order_item_id", itemIds) : Promise.resolve({ data: [] }),
    supabase.from("overheads").select("order_id, amount_inr, cancelled").in("order_id", orderIds),
    supabase.from("invoices").select("id, invoice_no, order_id, client_id, invoice_date, due_date, status, taxable_amount, cgst, sgst, igst, total").in("order_id", orderIds),
  ]);
  const purchases = (purchasesRes.data ?? []) as Purchase[];
  const shipItemsForOrders = (shipItemsRes.data ?? []) as ShipmentItem[];
  const invoices = (invoicesRes.data ?? []) as InvoiceRow[];

  // Shipments may contain items from other orders too: load full shipments so the split is right.
  const shipmentIds = [...new Set(shipItemsForOrders.map((s) => s.shipment_id))];
  let shipments: Shipment[] = [];
  let allShipItems: (ShipmentItem & { order_item: { quantity: string; unit_weight_kg: string | null } | null })[] = [];
  if (shipmentIds.length) {
    const [sRes, siRes] = await Promise.all([
      supabase.from("shipments").select("*").in("id", shipmentIds),
      supabase.from("shipment_items").select("*, order_item:order_items(quantity, unit_weight_kg)").in("shipment_id", shipmentIds),
    ]);
    shipments = (sRes.data ?? []) as Shipment[];
    allShipItems = (siRes.data ?? []) as typeof allShipItems;
  }

  const logisticsByItem = new Map<string, ReturnType<typeof d>>();
  const logisticsFinalByItem = new Map<string, boolean>();
  const unallocatedByOrder = new Map<string, ReturnType<typeof d>>();
  const warningsByOrder = new Map<string, string[]>();
  const itemOrder = new Map(items.map((i) => [i.id, i.order_id]));

  for (const sh of shipments) {
    const lines = allShipItems.filter((l) => l.shipment_id === sh.id);
    const finalised = sh.status === "finalised";
    let alloc: Map<string, ReturnType<typeof d>> | null = null;
    if (finalised) {
      alloc = new Map(lines.map((l) => [l.order_item_id, d(l.allocated_cost_inr)]));
    } else {
      const r = allocateByWeight(
        sh.total_cost_inr,
        lines.map((l) => ({ id: l.order_item_id, quantity: l.quantity, unitWeightKg: l.unit_weight_kg ?? l.order_item?.unit_weight_kg ?? null })),
      );
      if (r.ok) alloc = new Map(r.lines.map((x) => [x.id, x.allocatedInr]));
      else {
        // Do not guess: keep the whole cost unallocated and warn on each affected order.
        const affected = new Set(lines.map((l) => itemOrder.get(l.order_item_id)).filter(Boolean) as string[]);
        for (const oid of affected) {
          const share = d(sh.total_cost_inr).div(affected.size);
          unallocatedByOrder.set(oid, (unallocatedByOrder.get(oid) ?? d(0)).plus(share));
          const w = warningsByOrder.get(oid) ?? [];
          w.push(`Shipment ${sh.shipment_no}: ${r.error === "MISSING_WEIGHT" ? "a product weight is missing" : r.error}, so its cost isn't split yet.`);
          warningsByOrder.set(oid, w);
        }
      }
    }
    for (const l of lines) {
      if (alloc?.has(l.order_item_id)) {
        logisticsByItem.set(l.order_item_id, (logisticsByItem.get(l.order_item_id) ?? d(0)).plus(alloc.get(l.order_item_id)!));
      }
      logisticsFinalByItem.set(l.order_item_id, (logisticsFinalByItem.get(l.order_item_id) ?? true) && finalised);
    }
  }

  const { data: payRows } = invoices.length
    ? await supabase.from("payments").select("invoice_id, amount").in("invoice_id", invoices.map((i) => i.id))
    : { data: [] as { invoice_id: string; amount: string }[] };
  const today = todayISO();

  return orders.map((order) => {
    const oItems = items.filter((i) => i.order_id === order.id);
    const oPurch = purchases.filter((p) => oItems.some((i) => i.id === p.order_item_id));
    const inputs: ItemCostInput[] = oItems.map((i) => ({
      id: i.id,
      name: i.product_name,
      requiredQty: i.quantity,
      unitSellingPrice: i.unit_price_inr,
      purchases: oPurch
        .filter((p) => p.order_item_id === i.id)
        .map((p) => ({ quantity: p.quantity, unitPrice: p.unit_price, currency: p.currency, exchangeRate: p.exchange_rate, actualInr: p.amount_inr_actual, status: p.status })),
      logisticsInr: logisticsByItem.get(i.id) ?? 0,
      logisticsFinal: logisticsFinalByItem.get(i.id) ?? false,
    }));
    const overheads = (overheadsRes.data ?? []).filter((o) => o.order_id === order.id && !o.cancelled).map((o) => o.amount_inr);
    const unalloc = unallocatedByOrder.get(order.id) ?? d(0);
    const profit = orderProfit(inputs, overheads, unalloc);

    const oInv = invoices
      .filter((i) => i.order_id === order.id)
      .map((inv) => ({
        ...inv,
        payment: paymentSummary(inv.total, (payRows ?? []).filter((p) => p.invoice_id === inv.id), inv.due_date, today),
      }));
    const live = oInv.filter((i) => i.status === "issued" || i.status === "sent");
    const invoicedTotal = sum(live.map((i) => i.total));
    const received = sum(live.map((i) => i.payment.received));

    const purchasedQty = (id: string) => sum(oPurch.filter((p) => p.order_item_id === id && p.status !== "cancelled").map((p) => p.quantity));
    const inTransit = shipments.some((s) => s.status === "in_transit" && allShipItems.some((l) => l.shipment_id === s.id && oItems.some((i) => i.id === l.order_item_id)));
    const suggestedStatus = deriveOrderStatus({
      quotationConfirmed: order.quotation_confirmed,
      items: oItems.map((i) => ({ requiredQty: i.quantity, purchasedQty: purchasedQty(i.id), deliveredQty: i.delivered_qty })),
      anyShipmentInTransit: inTransit,
      invoices: oInv.map((i) => ({ status: i.status, total: i.total, received: i.payment.received })),
      cancelled: Boolean(order.cancelled_at),
    });

    return {
      order,
      items: oItems,
      purchases: oPurch,
      profit,
      unallocatedLogistics: unalloc.toFixed(2),
      allocationWarnings: warningsByOrder.get(order.id) ?? [],
      invoices: oInv,
      invoicedTotal: invoicedTotal.toFixed(2),
      received: received.toFixed(2),
      outstanding: invoicedTotal.minus(received).toFixed(2),
      suggestedStatus,
    };
  });
}
