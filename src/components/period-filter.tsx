"use client";

import Link from "next/link";
import { buttonClass, Select } from "@/components/ui";
import { PERIOD_LABELS, type Period, type PeriodKey } from "@/lib/reports/period";

/** Picking a date switches the period to "Custom dates" so what you typed is what you get. */
function toCustom(e: React.ChangeEvent<HTMLInputElement>) {
  const sel = e.currentTarget.form?.elements.namedItem("period");
  if (sel instanceof HTMLSelectElement) sel.value = "custom";
}

/** Date-range picker shared by the dashboard and reports. A plain GET form, so the URL holds the period. */
export function PeriodFilter({ period, action, hidden = {}, resetLabel }: { period: Period; action: string; hidden?: Record<string, string>; resetLabel?: string }) {
  return (
    <form action={action} className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-end">
      {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <label className="col-span-2 text-xs text-slate-500">
        <span className="mb-1 block">Period</span>
        <Select name="period" defaultValue={period.key} className="sm:w-52" aria-label="Period">
          {(Object.keys(PERIOD_LABELS) as PeriodKey[]).map((k) => <option key={k} value={k}>{PERIOD_LABELS[k]}</option>)}
        </Select>
      </label>
      <label className="text-xs text-slate-500">
        <span className="mb-1 block">From</span>
        <input type="date" name="from" defaultValue={period.from} onChange={toCustom} className="h-10 w-full rounded-lg border border-slate-300 px-2 text-sm sm:w-auto" />
      </label>
      <label className="text-xs text-slate-500">
        <span className="mb-1 block">To</span>
        <input type="date" name="to" defaultValue={period.to} onChange={toCustom} className="h-10 w-full rounded-lg border border-slate-300 px-2 text-sm sm:w-auto" />
      </label>
      <button className={buttonClass("secondary", "md", "col-span-2")}>Apply</button>
      {resetLabel && <Link href={action} className="self-center text-xs text-navy-700 underline">{resetLabel}</Link>}
    </form>
  );
}
