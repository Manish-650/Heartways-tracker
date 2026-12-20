import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDate(d: string | null | undefined): string {
  if (!d) return "—";
  const dt = new Date(d.length === 10 ? `${d}T00:00:00` : d);
  return dt.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

export function todayISO(): string {
  // Business runs in India: use IST for "today".
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

export const MARKETPLACES = [
  { value: "amazon_com", label: "Amazon.com (USA)" },
  { value: "amazon_in", label: "Amazon.in (India)" },
  { value: "alibaba", label: "Alibaba" },
  { value: "aliexpress", label: "AliExpress" },
  { value: "ebay", label: "eBay" },
  { value: "other", label: "Other" },
] as const;
export type Marketplace = (typeof MARKETPLACES)[number]["value"];

export function marketplaceLabel(v: string | null | undefined): string {
  return MARKETPLACES.find((m) => m.value === v)?.label ?? "—";
}
