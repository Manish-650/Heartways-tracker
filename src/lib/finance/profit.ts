import Decimal from "decimal.js";
import { convertPurchase, type PurchaseEntry } from "./currency";
import { d, pct, r2, safeDiv, sum, type Num } from "./money";

export interface ItemCostInput {
  id: string;
  name?: string;
  requiredQty: Num;
  unitSellingPrice: Num; // GST-exclusive, INR
  purchases: PurchaseEntry[];
  /** Sum of logistics allocated to this item from all shipments. */
  logisticsInr: Num;
  /** True only when every shipment carrying this item has a finalised cost. */
  logisticsFinal: boolean;
}

export interface ItemProfit {
  id: string;
  name?: string;
  requiredQty: Decimal;
  purchasedQty: Decimal;
  sellingValue: Decimal;
  purchaseCostInr: Decimal;
  logisticsInr: Decimal;
  logisticsPerUnit: Decimal | null;
  landedCost: Decimal;
  landedCostPerUnit: Decimal | null;
  grossProfit: Decimal;
  profitPerUnit: Decimal | null;
  marginPct: Decimal | null;
  markupPct: Decimal | null;
  fullyProcured: boolean;
  /** "final" only when fully procured and logistics finalised. */
  basis: "estimated" | "final";
  warnings: string[];
}

export function itemProfit(input: ItemCostInput): ItemProfit {
  const warnings: string[] = [];
  const required = d(input.requiredQty);
  const active = input.purchases.filter((p) => p.status !== "cancelled");
  const purchasedQty = sum(active.map((p) => p.quantity));
  const purchaseCost = sum(active.map((p) => convertPurchase(p).costInr));
  const logistics = r2(input.logisticsInr);
  const sellingValue = r2(required.times(d(input.unitSellingPrice)));
  const landed = purchaseCost.plus(logistics);
  const gross = sellingValue.minus(landed);
  const fullyProcured = purchasedQty.gte(required) && required.gt(0);

  if (!fullyProcured) warnings.push(`Only ${purchasedQty.toString()} of ${required.toString()} units purchased.`);
  if (!input.logisticsFinal) warnings.push("Logistics cost not finalised.");
  if (purchasedQty.gt(required)) warnings.push("Purchased more units than the client ordered.");

  return {
    id: input.id,
    name: input.name,
    requiredQty: required,
    purchasedQty,
    sellingValue,
    purchaseCostInr: purchaseCost,
    logisticsInr: logistics,
    logisticsPerUnit: safeDiv(logistics, required),
    landedCost: landed,
    landedCostPerUnit: safeDiv(landed, required),
    grossProfit: gross,
    profitPerUnit: safeDiv(gross, required),
    marginPct: pct(gross, sellingValue),
    markupPct: pct(gross, landed),
    fullyProcured,
    basis: fullyProcured && input.logisticsFinal ? "final" : "estimated",
    warnings,
  };
}

export interface OrderProfit {
  items: ItemProfit[];
  sellingValue: Decimal; // ex-GST
  purchaseCostInr: Decimal;
  logisticsInr: Decimal;
  landedCost: Decimal;
  grossProfit: Decimal;
  overheadsInr: Decimal;
  netProfit: Decimal;
  marginPct: Decimal | null;
  netMarginPct: Decimal | null;
  markupPct: Decimal | null;
  basis: "estimated" | "final";
}

/**
 * Order-level profitability. GST is deliberately absent: output GST is a liability, not revenue.
 * Overheads (anything not tied to a product: packing, bank charges, etc.) reduce NET profit only.
 */
export function orderProfit(items: ItemCostInput[], overheads: Num[] = [], unallocatedLogistics: Num = 0): OrderProfit {
  const rows = items.map(itemProfit);
  const sellingValue = sum(rows.map((r) => r.sellingValue));
  const purchase = sum(rows.map((r) => r.purchaseCostInr));
  // Logistics that could not be allocated (missing weights) still counts as a cost of the order.
  const logistics = sum(rows.map((r) => r.logisticsInr)).plus(r2(unallocatedLogistics));
  const landed = purchase.plus(logistics);
  const gross = sellingValue.minus(landed);
  const oh = sum(overheads);
  const net = gross.minus(oh);
  const basis = rows.length > 0 && rows.every((r) => r.basis === "final") && d(unallocatedLogistics).isZero() ? "final" : "estimated";
  return {
    items: rows,
    sellingValue,
    purchaseCostInr: purchase,
    logisticsInr: logistics,
    landedCost: landed,
    grossProfit: gross,
    overheadsInr: oh,
    netProfit: net,
    marginPct: pct(gross, sellingValue),
    netMarginPct: pct(net, sellingValue),
    markupPct: pct(gross, landed),
    basis,
  };
}
