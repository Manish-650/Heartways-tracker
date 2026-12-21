import { financialYear, financialYearRange } from "@/lib/finance/invoice-number";

export type PeriodKey = "this_month" | "last_month" | "this_fy" | "last_fy" | "all" | "custom";

export const PERIOD_LABELS: Record<PeriodKey, string> = {
  this_month: "This month",
  last_month: "Last month",
  this_fy: "This financial year",
  last_fy: "Last financial year",
  all: "All time",
  custom: "Custom dates",
};

export interface Period {
  key: PeriodKey;
  from: string; // inclusive, YYYY-MM-DD
  to: string; // inclusive, YYYY-MM-DD
  label: string;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const ALL_FROM = "2000-01-01";

function iso(d: Date) {
  return d.toISOString().slice(0, 10);
}

/** Turn ?period=…&from=…&to=… into a concrete date range. Unknown or broken input falls back to `fallback`. */
export function resolvePeriod(
  params: { period?: string; from?: string; to?: string },
  today: string,
  fyStartMonth = 4,
  fallback: PeriodKey = "this_fy",
): Period {
  let key = (params.period as PeriodKey) in PERIOD_LABELS ? (params.period as PeriodKey) : undefined;
  if (!key && (params.from || params.to)) key = "custom";
  key ??= fallback;
  const [y, m] = today.split("-").map(Number);

  switch (key) {
    case "this_month":
      return { key, from: iso(new Date(Date.UTC(y, m - 1, 1))), to: iso(new Date(Date.UTC(y, m, 0))), label: PERIOD_LABELS[key] };
    case "last_month":
      return { key, from: iso(new Date(Date.UTC(y, m - 2, 1))), to: iso(new Date(Date.UTC(y, m - 1, 0))), label: PERIOD_LABELS[key] };
    case "this_fy": {
      const r = financialYearRange(today, fyStartMonth);
      return { key, ...r, label: `FY ${financialYear(today, fyStartMonth)}` };
    }
    case "last_fy": {
      const start = financialYearRange(today, fyStartMonth).from;
      const prevDay = iso(new Date(Date.parse(start) - 86_400_000));
      const r = financialYearRange(prevDay, fyStartMonth);
      return { key, ...r, label: `FY ${financialYear(prevDay, fyStartMonth)}` };
    }
    case "all":
      return { key, from: ALL_FROM, to: today, label: PERIOD_LABELS[key] };
    case "custom": {
      const from = params.from && ISO.test(params.from) ? params.from : ALL_FROM;
      const to = params.to && ISO.test(params.to) ? params.to : today;
      return from <= to ? { key, from, to, label: PERIOD_LABELS[key] } : { key, from: to, to: from, label: PERIOD_LABELS[key] };
    }
  }
}

/** Query string that reproduces a period (for links and exports). */
export function periodQuery(p: Period): string {
  return p.key === "custom" ? `period=custom&from=${p.from}&to=${p.to}` : `period=${p.key}`;
}
