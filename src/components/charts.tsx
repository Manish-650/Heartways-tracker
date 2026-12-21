"use client";

import { useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/utils";

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const inr2 = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Axis ticks: in full under 10,000, compact (1.2L / 3.4Cr in Indian style) above it. */
function compactINR(v: number) {
  const a = Math.abs(v);
  if (a >= 1e7) return `₹${+(v / 1e7).toFixed(a >= 1e8 ? 0 : 1)}Cr`;
  if (a >= 1e5) return `₹${+(v / 1e5).toFixed(a >= 1e6 ? 0 : 1)}L`;
  if (a >= 1e4) return `₹${+(v / 1e3).toFixed(0)}K`;
  return inr.format(v);
}

/** Round "nice" tick step so the axis reads 0 / 50K / 1L / 1.5L… */
function niceMax(max: number, ticks = 4) {
  if (max <= 0) return { top: ticks, step: 1 };
  const raw = max / ticks;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  return { top: step * ticks, step };
}

export interface MonthPoint {
  label: string;
  value: number;
  count: number;
}

/**
 * Single-series monthly column chart. Hover or tab onto a month for its exact value; "Table" shows the numbers.
 * One series only, so no legend: the card title says what is plotted.
 */
export function MonthlyColumns({ data, count, emptyText = "Nothing in this period yet." }: { data: MonthPoint[]; count: [singular: string, plural: string]; emptyText?: string }) {
  const n = (c: number) => `${c} ${c === 1 ? count[0] : count[1]}`;
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const id = useId();
  // Draw at the card's real width so text stays at true pixel size on phones and wide screens alike.
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [table]);
  const max = Math.max(0, ...data.map((d) => d.value));
  const allZero = data.every((d) => d.value === 0);

  const H = 220, L = 52, R = 8, T = 12, B = 28;
  const plotW = W - L - R, plotH = H - T - B;
  const { top, step } = niceMax(max);
  const band = plotW / Math.max(1, data.length);
  const barW = Math.min(24, band * 0.6);
  const y = (v: number) => T + plotH - (v / top) * plotH;
  const labelEvery = Math.ceil(data.length / Math.max(1, Math.floor(plotW / 48)));

  return (
    <div>
      <div className="mb-2 flex justify-end">
        <button type="button" onClick={() => setTable((t) => !t)} className="text-xs text-navy-700 underline" aria-pressed={table}>
          {table ? "Chart" : "Table"}
        </button>
      </div>
      {allZero ? (
        <p className="py-10 text-center text-sm text-slate-500">{emptyText}</p>
      ) : table ? (
        <table className="w-full text-sm tabular-nums">
          <thead><tr className="text-left text-xs text-slate-500"><th className="py-1 font-medium">Month</th><th className="py-1 text-right font-medium">Amount</th><th className="py-1 text-right font-medium">{count[1].charAt(0).toUpperCase() + count[1].slice(1)}</th></tr></thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.label} className="border-t border-slate-100"><td className="py-1">{d.label}</td><td className="py-1 text-right">{inr2.format(d.value)}</td><td className="py-1 text-right">{d.count}</td></tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="relative" ref={box}>
          <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block max-w-full" role="group" aria-labelledby={`${id}-desc`} onMouseLeave={() => setHover(null)}>
            <desc id={`${id}-desc`}>Monthly amounts. Use Tab to move between months, or press Table for all values.</desc>
            {Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step).map((t) => (
              <g key={t}>
                <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="#e2e8f0" strokeWidth={1} />
                <text x={L - 6} y={y(t)} dy="0.32em" textAnchor="end" className="fill-slate-500 text-[11px] tabular-nums">{compactINR(t)}</text>
              </g>
            ))}
            {data.map((d, i) => {
              const cx = L + band * i + band / 2;
              const h = Math.max(0, y(0) - y(d.value));
              const r = Math.min(4, h, barW / 2);
              const x0 = cx - barW / 2, x1 = cx + barW / 2, yt = y(d.value), yb = y(0);
              // Rounded data end, square at the baseline.
              const path = h > 0 ? `M${x0},${yb} V${yt + r} Q${x0},${yt} ${x0 + r},${yt} H${x1 - r} Q${x1},${yt} ${x1},${yt + r} V${yb} Z` : "";
              const active = hover === i;
              return (
                <g
                  key={d.label}
                  tabIndex={0}
                  role="img"
                  aria-label={`${d.label}: ${inr2.format(d.value)}, ${n(d.count)}`}
                  onMouseEnter={() => setHover(i)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                  className="outline-none"
                >
                  {/* Hit target: the whole month band, much bigger than the bar. */}
                  <rect x={L + band * i} y={T} width={band} height={plotH} fill={active ? "#eef2fb" : "transparent"} />
                  {path && <path d={path} fill={active ? "#213567" : "#3b5bab"} />}
                  {i % labelEvery === 0 && (
                    <text x={cx} y={H - 10} textAnchor="middle" className="fill-slate-500 text-[11px]">{d.label}</text>
                  )}
                </g>
              );
            })}
            <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} stroke="#cbd5e1" strokeWidth={1} />
          </svg>
          {hover !== null && data[hover] && (
            <div
              className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-md"
              style={{ left: `${((L + band * hover + band / 2) / W) * 100}%` }}
            >
              <div className="font-medium text-slate-900">{data[hover].label}</div>
              <div className="tabular-nums text-slate-700">{inr2.format(data[hover].value)}</div>
              <div className="text-slate-500">{n(data[hover].count)}</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export interface RankRow {
  key: string;
  label: string;
  value: number;
  sub?: string;
  href?: string;
}

/** Horizontal ranking: name, a thin bar proportional to the value, and the value at the tip. */
export function RankedBars({ rows, emptyText = "Nothing in this period yet." }: { rows: RankRow[]; emptyText?: string }) {
  const max = Math.max(0, ...rows.map((r) => r.value));
  if (!rows.length || max === 0) return <p className="py-8 text-center text-sm text-slate-500">{emptyText}</p>;
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.key}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className={cn("min-w-0 truncate", r.key === "__others" ? "text-slate-500" : "text-slate-800")} title={r.label}>
              {r.href ? <a href={r.href} className="hover:underline">{r.label}</a> : r.label}
            </span>
            <span className="shrink-0 tabular-nums font-medium text-slate-900">{inr.format(r.value)}</span>
          </div>
          <div className="h-2 rounded-full bg-slate-100" aria-hidden>
            <div className={cn("h-2 rounded-full", r.key === "__others" ? "bg-slate-400" : "bg-navy-500")} style={{ width: `${Math.max(1, (r.value / max) * 100)}%` }} />
          </div>
          {r.sub && <div className="mt-0.5 text-xs text-slate-500">{r.sub}</div>}
        </li>
      ))}
    </ul>
  );
}
