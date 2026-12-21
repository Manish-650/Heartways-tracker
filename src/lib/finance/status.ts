import Decimal from "decimal.js";
import { d, r2, sum, type Num } from "./money";

export type PaymentStatus = "unpaid" | "partially_paid" | "fully_paid" | "overdue";

export interface PaymentRecord {
  amount: Num; // positive = received; negative = reversal/correction entry
}

export interface PaymentSummary {
  total: Decimal;
  /** Advance already received before this invoice (printed on it and deducted). */
  advance: Decimal;
  /** Payments recorded against this invoice (net of reversals). */
  received: Decimal;
  /** Payable after the advance: total − advance. */
  payable: Decimal;
  balance: Decimal;
  status: PaymentStatus;
  overpaid: boolean;
}

/** Outstanding = invoice total − advance − net payments (reversals are negative entries). */
export function paymentSummary(invoiceTotal: Num, payments: PaymentRecord[], dueDate: string | null, today: string, advance: Num = 0): PaymentSummary {
  const total = r2(invoiceTotal);
  const adv = r2(advance);
  const received = sum(payments.map((p) => p.amount));
  const payable = total.minus(adv);
  const balance = payable.minus(received);
  let status: PaymentStatus;
  if (balance.lte(0)) status = "fully_paid";
  else if (dueDate && today > dueDate) status = "overdue";
  else if (received.gt(0) || adv.gt(0)) status = "partially_paid";
  else status = "unpaid";
  return { total, advance: adv, received, payable, balance, status, overpaid: balance.isNegative() };
}

export const ORDER_STATUSES = [
  "order_received",
  "quotation_confirmed",
  "procurement_pending",
  "partially_purchased",
  "fully_purchased",
  "in_transit",
  "delivered",
  "invoice_generated",
  "invoice_sent",
  "partially_paid",
  "completed",
  "cancelled",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  order_received: "Order Received",
  quotation_confirmed: "Quotation Confirmed",
  procurement_pending: "Procurement Pending",
  partially_purchased: "Partially Purchased",
  fully_purchased: "Fully Purchased",
  in_transit: "In Transit",
  delivered: "Delivered",
  invoice_generated: "Invoice Generated",
  invoice_sent: "Invoice Sent",
  partially_paid: "Partially Paid",
  completed: "Completed",
  cancelled: "Cancelled",
};

export interface OrderFacts {
  quotationConfirmed: boolean;
  items: { requiredQty: Num; purchasedQty: Num; deliveredQty: Num }[];
  anyShipmentInTransit: boolean;
  /** received = payments + advance on that invoice. Proformas are ignored: they aren't sales. */
  invoices: { status: "draft" | "issued" | "sent" | "cancelled"; kind?: "tax_invoice" | "proforma"; total: Num; received: Num }[];
  cancelled: boolean;
}

/**
 * Derive the status the order SHOULD have from its records. The app suggests this automatically;
 * a manual override is allowed but audited. An order is Completed only when every product is delivered,
 * an invoice has been sent, and all invoices are fully paid: payment alone never closes an order.
 */
export function deriveOrderStatus(f: OrderFacts): OrderStatus {
  if (f.cancelled) return "cancelled";
  const items = f.items;
  const allPurchased = items.length > 0 && items.every((i) => d(i.purchasedQty).gte(d(i.requiredQty)));
  const anyPurchased = items.some((i) => d(i.purchasedQty).gt(0));
  const allDelivered = items.length > 0 && items.every((i) => d(i.deliveredQty).gte(d(i.requiredQty)));
  const live = f.invoices.filter((i) => i.status !== "cancelled" && i.kind !== "proforma");
  const issued = live.filter((i) => i.status === "issued" || i.status === "sent");
  const sent = live.filter((i) => i.status === "sent");
  const billed = sum(issued.map((i) => i.total));
  const received = sum(issued.map((i) => i.received));
  const fullyPaid = issued.length > 0 && received.gte(billed);

  if (allDelivered && sent.length > 0 && fullyPaid) return "completed";
  if (issued.length > 0 && received.gt(0)) return "partially_paid";
  if (sent.length > 0) return "invoice_sent";
  if (issued.length > 0 || live.length > 0) return "invoice_generated";
  if (allDelivered) return "delivered";
  if (f.anyShipmentInTransit) return "in_transit";
  if (allPurchased) return "fully_purchased";
  if (anyPurchased) return "partially_purchased";
  if (f.quotationConfirmed) return "procurement_pending";
  return "order_received";
}

/** Progress 0..100 for the progress bar. */
export function orderProgress(s: OrderStatus): number {
  if (s === "cancelled") return 0;
  const idx = ORDER_STATUSES.indexOf(s);
  return Math.round((idx / (ORDER_STATUSES.length - 2)) * 100);
}
