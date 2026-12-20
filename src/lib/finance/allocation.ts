import Decimal from "decimal.js";
import { d, r2, sum, type Num } from "./money";

export interface AllocationInput {
  id: string;
  quantity: Num;
  /** Weight of ONE unit in kg. null/undefined/0 means "missing". */
  unitWeightKg: Num | null;
}

export interface AllocationLine {
  id: string;
  quantity: Decimal;
  unitWeightKg: Decimal;
  totalWeightKg: Decimal;
  /** Share of the shipment, 0..1 (unrounded). */
  share: Decimal;
  allocatedInr: Decimal;
  perUnitInr: Decimal | null;
}

export type AllocationResult =
  | { ok: true; totalWeightKg: Decimal; totalCostInr: Decimal; lines: AllocationLine[] }
  | { ok: false; error: "MISSING_WEIGHT"; missingIds: string[] }
  | { ok: false; error: "INVALID_QUANTITY"; invalidIds: string[] }
  | { ok: false; error: "NO_ITEMS" }
  | { ok: false; error: "NEGATIVE_COST" };

/**
 * Split one combined logistics expense across products by each product's total weight
 * (quantity × unit weight). Never guesses a weight: any missing weight returns an error.
 * Each allocation is rounded to paise and the rounding difference is added to the final line,
 * so the allocations always add up exactly to the original expense.
 */
export function allocateByWeight(totalCost: Num, items: AllocationInput[]): AllocationResult {
  const total = r2(totalCost);
  if (total.isNegative()) return { ok: false, error: "NEGATIVE_COST" };
  if (items.length === 0) return { ok: false, error: "NO_ITEMS" };

  const missing = items.filter((i) => i.unitWeightKg === null || i.unitWeightKg === undefined || d(i.unitWeightKg).lte(0));
  if (missing.length) return { ok: false, error: "MISSING_WEIGHT", missingIds: missing.map((i) => i.id) };

  const invalid = items.filter((i) => d(i.quantity).lte(0));
  if (invalid.length) return { ok: false, error: "INVALID_QUANTITY", invalidIds: invalid.map((i) => i.id) };

  const weights = items.map((i) => d(i.quantity).times(d(i.unitWeightKg)));
  const totalWeight = sum(weights);

  let running = d(0);
  const lines: AllocationLine[] = items.map((item, idx) => {
    const share = weights[idx].div(totalWeight);
    const isLast = idx === items.length - 1;
    const allocated = isLast ? total.minus(running) : r2(total.times(share));
    running = running.plus(allocated);
    const qty = d(item.quantity);
    return {
      id: item.id,
      quantity: qty,
      unitWeightKg: d(item.unitWeightKg),
      totalWeightKg: weights[idx],
      share,
      allocatedInr: allocated,
      perUnitInr: qty.isZero() ? null : allocated.div(qty),
    };
  });

  return { ok: true, totalWeightKg: totalWeight, totalCostInr: total, lines };
}
