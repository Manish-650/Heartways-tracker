import Decimal from "decimal.js";
import { d, r2, type Num } from "./money";

export type Currency = "INR" | "USD";

export interface PurchaseEntry {
  id?: string;
  quantity: Num;
  unitPrice: Num;
  currency: Currency;
  /** INR per 1 unit of `currency`. Must be 1 for INR. Locked at purchase time. */
  exchangeRate: Num;
  /**
   * Optional: the rupees actually debited (bank / card statement), which includes forex markup.
   * When given, it is the cost used for profit; otherwise qty × price × rate.
   */
  actualInr?: Num | null;
  status?: "ordered" | "received" | "cancelled";
}

export interface ConvertedPurchase {
  originalAmount: Decimal;
  computedInr: Decimal;
  costInr: Decimal;
  unitCostInr: Decimal | null;
  usesActualInr: boolean;
}

export function validateRate(currency: Currency, rate: Num): string | null {
  const r = d(rate);
  if (currency === "INR" && !r.eq(1)) return "Exchange rate for INR purchases must be 1.";
  if (r.lte(0)) return "Exchange rate must be greater than zero.";
  return null;
}

/** Convert one purchase entry to INR using its own locked rate snapshot. */
export function convertPurchase(p: PurchaseEntry): ConvertedPurchase {
  const qty = d(p.quantity);
  const original = qty.times(d(p.unitPrice));
  const rate = p.currency === "INR" ? d(1) : d(p.exchangeRate);
  const computed = r2(original.times(rate));
  const usesActual = p.actualInr !== null && p.actualInr !== undefined && p.actualInr !== "";
  const cost = usesActual ? r2(p.actualInr) : computed;
  return {
    originalAmount: original,
    computedInr: computed,
    costInr: cost,
    unitCostInr: qty.isZero() ? null : cost.div(qty),
    usesActualInr: usesActual,
  };
}

export function usdToInr(usd: Num, rate: Num): Decimal {
  return r2(d(usd).times(d(rate)));
}

export function inrToUsd(inr: Num, rate: Num): Decimal | null {
  const r = d(rate);
  if (r.isZero()) return null;
  return d(inr).div(r).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}
