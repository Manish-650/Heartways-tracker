import Decimal from "decimal.js";
import { allocateByWeight } from "./allocation";
import type { Currency } from "./currency";
import { d, sum, type Num } from "./money";
import { orderProfit, type ItemCostInput, type OrderProfit } from "./profit";

/**
 * Everything about one batch of orders' costs, in plain data, so the whole calculation is a pure, tested
 * function. The server only loads rows and passes them in.
 */
export interface OFItem {
  id: string;
  order_id: string;
  product_name: string;
  quantity: Num;
  unit_price_inr: Num;
  unit_weight_kg: Num | null;
  /** Bought in India and delivered without the logistics company: no shipping cost is expected. */
  no_logistics?: boolean;
}
export interface OFPurchase {
  order_item_id: string;
  quantity: Num;
  unit_price: Num;
  currency: Currency;
  exchange_rate: Num;
  amount_inr_actual: Num | null;
  status: "ordered" | "received" | "cancelled";
}
export interface OFShipment {
  id: string;
  shipment_no: string;
  status: "draft" | "in_transit" | "arrived" | "finalised";
  total_cost_inr: Num;
}
export interface OFShipmentLine {
  shipment_id: string;
  order_item_id: string;
  /** Order the line's item belongs to. Shipments can mix orders. */
  order_id: string;
  quantity: Num;
  unit_weight_kg: Num | null;
  /** Stored split: only meaningful once the shipment is finalised. */
  allocated_cost_inr: Num | null;
}
export interface OFOverhead {
  order_id: string | null;
  amount_inr: Num;
  cancelled: boolean;
}

export interface OrderCosts {
  profit: OrderProfit;
  unallocatedLogistics: Decimal;
  warnings: string[];
  shippedQty: Map<string, Decimal>;
}

/**
 * Logistics for each product:
 * - finalised shipment → its stored split;
 * - draft / in-transit / arrived shipment → a live split by weight (estimate);
 * - a shipment with a missing weight can't be split: its cost is shared evenly between the orders in it as a
 *   clearly flagged placeholder (leaving it out would overstate profit).
 * A product's logistics is final only when every unit it needs has travelled in finalised shipments, or when it
 * is marked "no shipping cost" and has never been in a shipment.
 */
export function computeOrderCosts(
  orderIds: string[],
  items: OFItem[],
  purchases: OFPurchase[],
  shipments: OFShipment[],
  lines: OFShipmentLine[],
  overheads: OFOverhead[],
): Map<string, OrderCosts> {
  const logistics = new Map<string, Decimal>();
  const shippedQty = new Map<string, Decimal>();
  const allLinesFinal = new Map<string, boolean>();
  const unallocated = new Map<string, Decimal>();
  const warnings = new Map<string, string[]>();
  const warn = (oid: string, w: string) => warnings.set(oid, [...(warnings.get(oid) ?? []), w]);

  for (const sh of shipments) {
    const sl = lines.filter((l) => l.shipment_id === sh.id);
    if (!sl.length) continue;
    const finalised = sh.status === "finalised";
    let split: Map<string, Decimal> | null = null;
    if (finalised) {
      split = new Map(sl.map((l) => [l.order_item_id, d(l.allocated_cost_inr)]));
    } else {
      const r = allocateByWeight(sh.total_cost_inr, sl.map((l) => ({ id: l.order_item_id, quantity: l.quantity, unitWeightKg: l.unit_weight_kg })));
      if (r.ok) split = new Map(r.lines.map((x) => [x.id, x.allocatedInr]));
      else {
        const affected = [...new Set(sl.map((l) => l.order_id))];
        const each = d(sh.total_cost_inr).div(affected.length).toDecimalPlaces(2);
        affected.forEach((oid, i) => {
          // last order takes the rounding remainder so the shipment total is never lost or doubled
          const share = i === affected.length - 1 ? d(sh.total_cost_inr).minus(each.times(affected.length - 1)) : each;
          unallocated.set(oid, (unallocated.get(oid) ?? d(0)).plus(share));
          warn(oid, `Shipment ${sh.shipment_no}: a product weight is missing, so ${share.toFixed(2)} of its cost is counted as a placeholder until the weights are filled in.`);
        });
      }
    }
    for (const l of sl) {
      if (split?.has(l.order_item_id)) logistics.set(l.order_item_id, (logistics.get(l.order_item_id) ?? d(0)).plus(split.get(l.order_item_id)!));
      shippedQty.set(l.order_item_id, (shippedQty.get(l.order_item_id) ?? d(0)).plus(d(l.quantity)));
      allLinesFinal.set(l.order_item_id, (allLinesFinal.get(l.order_item_id) ?? true) && finalised);
    }
  }

  const out = new Map<string, OrderCosts>();
  for (const oid of orderIds) {
    const oItems = items.filter((i) => i.order_id === oid);
    const inputs: ItemCostInput[] = oItems.map((i) => {
      const shipped = shippedQty.get(i.id) ?? d(0);
      const inShipments = shipped.gt(0);
      let logisticsFinal: boolean;
      if (inShipments) {
        logisticsFinal = Boolean(allLinesFinal.get(i.id)) && shipped.gte(d(i.quantity));
        if (Boolean(allLinesFinal.get(i.id)) && shipped.lt(d(i.quantity))) {
          warn(oid, `${i.product_name}: only ${shipped.toString()} of ${d(i.quantity).toString()} units have shipped, so its shipping cost isn't final yet.`);
        }
      } else {
        logisticsFinal = Boolean(i.no_logistics);
      }
      return {
        id: i.id,
        name: i.product_name,
        requiredQty: i.quantity,
        unitSellingPrice: i.unit_price_inr,
        purchases: purchases
          .filter((p) => p.order_item_id === i.id)
          .map((p) => ({ quantity: p.quantity, unitPrice: p.unit_price, currency: p.currency, exchangeRate: p.exchange_rate, actualInr: p.amount_inr_actual, status: p.status })),
        logisticsInr: logistics.get(i.id) ?? 0,
        logisticsFinal,
      };
    });
    const oh = overheads.filter((o) => o.order_id === oid && !o.cancelled).map((o) => o.amount_inr);
    const un = unallocated.get(oid) ?? d(0);
    out.set(oid, { profit: orderProfit(inputs, oh, un), unallocatedLogistics: un, warnings: warnings.get(oid) ?? [], shippedQty });
  }
  return out;
}

/** Business-level totals: estimated and actual kept apart, overheads (order-linked + general) giving net profit. */
export function businessProfit(orders: OrderProfit[], generalOverheads: Num[]) {
  const actual = orders.filter((o) => o.basis === "final");
  const estimated = orders.filter((o) => o.basis === "estimated");
  const gross = sum(orders.map((o) => o.grossProfit));
  const orderOverheads = sum(orders.map((o) => o.overheadsInr));
  const general = sum(generalOverheads);
  return {
    sales: sum(orders.map((o) => o.sellingValue)),
    purchase: sum(orders.map((o) => o.purchaseCostInr)),
    logistics: sum(orders.map((o) => o.logisticsInr)),
    landed: sum(orders.map((o) => o.landedCost)),
    grossActual: sum(actual.map((o) => o.grossProfit)),
    grossEstimated: sum(estimated.map((o) => o.grossProfit)),
    gross,
    orderOverheads,
    generalOverheads: general,
    net: gross.minus(orderOverheads).minus(general),
    actualCount: actual.length,
    estimatedCount: estimated.length,
  };
}
