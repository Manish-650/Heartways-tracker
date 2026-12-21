import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { d, sum } from "@/lib/finance/money";
import { computeOrderCosts, type OFOverhead } from "@/lib/finance/order-financials";
import type { OrderProfit } from "@/lib/finance/profit";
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
  kind: "tax_invoice" | "proforma";
  advance_inr: string;
  sent_at: string | null;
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
  shippedQty: Record<string, string>;
  /** Purchase/shipping costs not entered yet (e.g. imported history): leave out of profit totals. */
  costsExcluded: boolean;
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
    supabase.from("invoices").select("id, invoice_no, order_id, client_id, invoice_date, due_date, status, kind, advance_inr, sent_at, taxable_amount, cgst, sgst, igst, total").in("order_id", orderIds),
  ]);
  const purchases = (purchasesRes.data ?? []) as Purchase[];
  const shipItemsForOrders = (shipItemsRes.data ?? []) as ShipmentItem[];
  const invoices = (invoicesRes.data ?? []) as InvoiceRow[];

  // Shipments may contain items from other orders too: load full shipments so the split is right.
  const shipmentIds = [...new Set(shipItemsForOrders.map((s) => s.shipment_id))];
  let shipments: Shipment[] = [];
  let allShipItems: (ShipmentItem & { order_item: { order_id: string } | null })[] = [];
  if (shipmentIds.length) {
    const [sRes, siRes] = await Promise.all([
      supabase.from("shipments").select("*").in("id", shipmentIds),
      supabase.from("shipment_items").select("*, order_item:order_items(order_id)").in("shipment_id", shipmentIds),
    ]);
    shipments = (sRes.data ?? []) as Shipment[];
    allShipItems = (siRes.data ?? []) as typeof allShipItems;
  }

  // All the money maths happens in one pure, unit-tested function.
  const costs = computeOrderCosts(
    orderIds,
    items,
    purchases,
    shipments,
    allShipItems.map((l) => ({ ...l, order_id: l.order_item?.order_id ?? "" })),
    (overheadsRes.data ?? []) as OFOverhead[],
  );

  const { data: payRows } = invoices.length
    ? await supabase.from("payments").select("invoice_id, amount").in("invoice_id", invoices.map((i) => i.id))
    : { data: [] as { invoice_id: string; amount: string }[] };
  const today = todayISO();

  return orders.map((order) => {
    const oItems = items.filter((i) => i.order_id === order.id);
    const oPurch = purchases.filter((p) => oItems.some((i) => i.id === p.order_item_id));
    const c = costs.get(order.id)!;
    const profit = c.profit;

    const oInv = invoices
      .filter((i) => i.order_id === order.id)
      .map((inv) => ({
        ...inv,
        payment: paymentSummary(inv.total, (payRows ?? []).filter((p) => p.invoice_id === inv.id), inv.due_date, today, inv.advance_inr),
      }));
    const issued = oInv.filter((i) => i.status === "issued" || i.status === "sent");
    // Sales = tax invoices only. Money received = every payment on the order, including advances paid
    // against a proforma (which the tax invoice then shows as "Advance received").
    const invoicedTotal = sum(issued.filter((i) => i.kind !== "proforma").map((i) => i.total));
    const received = sum(issued.map((i) => i.payment.received));

    const purchasedQty = (id: string) => sum(oPurch.filter((p) => p.order_item_id === id && p.status !== "cancelled").map((p) => p.quantity));
    const inTransit = shipments.some((s) => s.status === "in_transit" && allShipItems.some((l) => l.shipment_id === s.id && oItems.some((i) => i.id === l.order_item_id)));
    const suggestedStatus = deriveOrderStatus({
      quotationConfirmed: order.quotation_confirmed,
      items: oItems.map((i) => ({ requiredQty: i.quantity, purchasedQty: purchasedQty(i.id), deliveredQty: i.delivered_qty })),
      anyShipmentInTransit: inTransit,
      invoices: oInv.map((i) => ({ status: i.status, kind: i.kind, total: i.total, received: i.payment.received.plus(i.payment.advance) })),
      cancelled: Boolean(order.cancelled_at),
    });

    return {
      order,
      items: oItems,
      purchases: oPurch,
      profit,
      unallocatedLogistics: c.unallocatedLogistics.toFixed(2),
      allocationWarnings: c.warnings,
      shippedQty: Object.fromEntries(oItems.map((i) => [i.id, (c.shippedQty.get(i.id) ?? d(0)).toString()])),
      invoices: oInv,
      invoicedTotal: invoicedTotal.toFixed(2),
      received: received.toFixed(2),
      outstanding: invoicedTotal.minus(received).toFixed(2),
      suggestedStatus,
      costsExcluded: Boolean(order.costs_not_entered),
    };
  });
}
