import Decimal from "decimal.js";

// One configured Decimal for the whole app: 40 significant digits, banker-safe half-up rounding.
export const Dec = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
export type Dec = Decimal;

export type Num = Decimal | number | string | null | undefined;

/** Convert anything numeric (DB numerics arrive as strings) to a Decimal. null/undefined/"" -> 0. */
export function d(v: Num): Decimal {
  if (v === null || v === undefined || v === "") return new Dec(0);
  if (v instanceof Decimal) return new Dec(v);
  return new Dec(v);
}

/** Round to paise (2 dp, half-up). */
export function r2(v: Num): Decimal {
  return d(v).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function sum(values: Num[]): Decimal {
  return values.reduce<Decimal>((acc, v) => acc.plus(d(v)), new Dec(0));
}

/** Safe division: returns null when the divisor is zero (never a fake 0% or Infinity). */
export function safeDiv(a: Num, b: Num): Decimal | null {
  const den = d(b);
  if (den.isZero()) return null;
  return d(a).div(den);
}

/** Percentage (a / b * 100) rounded to 2 dp, or null when b is zero. */
export function pct(a: Num, b: Num): Decimal | null {
  const q = safeDiv(a, b);
  return q === null ? null : q.times(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

const inrFmt = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const numFmt = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** ₹1,23,456.78 (Indian digit grouping). */
export function formatINR(v: Num): string {
  return inrFmt.format(r2(v).toNumber());
}

/** 1,23,456.78 without the currency symbol (for invoice tables). */
export function formatAmount(v: Num): string {
  return numFmt.format(r2(v).toNumber());
}

export function formatUSD(v: Num): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(d(v).toNumber());
}

export function formatPct(v: Decimal | null): string {
  return v === null ? "—" : `${v.toFixed(2)}%`;
}
