import type Decimal from "decimal.js";
import { d, formatINR, type Num } from "@/lib/finance/money";
import { cn } from "@/lib/utils";

/** INR amount; profit=true colours it green (≥0) or red (<0). */
export function Money({ value, profit, className }: { value: Num | Decimal; profit?: boolean; className?: string }) {
  const v = d(value as Num);
  return (
    <span className={cn("tabular-nums", profit && (v.isNegative() ? "text-red-600" : "text-emerald-700"), className)}>{formatINR(v)}</span>
  );
}
