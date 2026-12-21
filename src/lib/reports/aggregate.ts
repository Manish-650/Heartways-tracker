import { d, Dec, type Num } from "@/lib/finance/money";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export interface MonthBucket {
  month: string; // "2026-04"
  label: string; // "Apr 26"
  value: Dec;
  count: number;
}

export function monthLabel(month: string) {
  const [y, m] = month.split("-");
  return `${MONTHS[Number(m) - 1]} ${y.slice(2)}`;
}

/**
 * Sum values into calendar months between from and to (inclusive), with empty months kept as zero so a
 * chart's gaps are real gaps. When `from` is far before the first row (an "All time" range), the range
 * starts at the first row's month instead. At most `maxMonths` buckets (the latest ones) are returned.
 */
export function groupByMonth(rows: { date: string; value: Num }[], from: string, to: string, maxMonths = 36): MonthBucket[] {
  const inRange = rows.filter((r) => r.date >= from && r.date <= to);
  let start = from.slice(0, 7);
  const firstRow = inRange.reduce<string | null>((m, r) => (m === null || r.date < m ? r.date : m), null);
  if (firstRow && firstRow.slice(0, 7) > start && from <= "2000-12-31") start = firstRow.slice(0, 7);
  const end = to.slice(0, 7);

  const buckets = new Map<string, MonthBucket>();
  let [y, m] = start.split("-").map(Number);
  while (`${y}-${String(m).padStart(2, "0")}` <= end) {
    const key = `${y}-${String(m).padStart(2, "0")}`;
    buckets.set(key, { month: key, label: monthLabel(key), value: new Dec(0), count: 0 });
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  for (const r of inRange) {
    const b = buckets.get(r.date.slice(0, 7));
    if (b) { b.value = b.value.plus(d(r.value)); b.count += 1; }
  }
  const all = [...buckets.values()];
  return all.slice(Math.max(0, all.length - maxMonths));
}

export interface Ranked {
  key: string;
  label: string;
  value: Dec;
  qty: Dec;
}

/** Total by key, largest first. Anything past the first `n` is folded into one "Others" row. */
export function rankBy(rows: { key: string; label: string; value: Num; qty?: Num }[], n = 8): Ranked[] {
  const map = new Map<string, Ranked>();
  for (const r of rows) {
    const cur = map.get(r.key) ?? { key: r.key, label: r.label, value: new Dec(0), qty: new Dec(0) };
    cur.value = cur.value.plus(d(r.value));
    cur.qty = cur.qty.plus(d(r.qty ?? 0));
    map.set(r.key, cur);
  }
  const sorted = [...map.values()].sort((a, b) => b.value.comparedTo(a.value) || a.label.localeCompare(b.label));
  if (sorted.length <= n) return sorted;
  const rest = sorted.slice(n);
  return [
    ...sorted.slice(0, n),
    {
      key: "__others",
      label: `Others (${rest.length})`,
      value: rest.reduce((s, r) => s.plus(r.value), new Dec(0)),
      qty: rest.reduce((s, r) => s.plus(r.qty), new Dec(0)),
    },
  ];
}
