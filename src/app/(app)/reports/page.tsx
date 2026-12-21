import Link from "next/link";
import { PeriodFilter } from "@/components/period-filter";
import { buttonClass, Card, CardBody, EmptyState, PageHeader, Table, Td, Th } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { isReportId, loadReport, REPORT_IDS, REPORTS, type ReportColumn, type Cell } from "@/lib/data/reports";
import { getSettings } from "@/lib/data/settings";
import { formatAmount } from "@/lib/finance/money";
import { periodQuery, resolvePeriod } from "@/lib/reports/period";
import { createClient } from "@/lib/supabase/server";
import { cn, formatDate, todayISO } from "@/lib/utils";

export const metadata = { title: "Reports" };

function show(c: ReportColumn, v: Cell) {
  if (v === null || v === "") return c.kind === "money" ? "—" : "";
  if (c.kind === "money") return formatAmount(v);
  if (c.kind === "date") return formatDate(String(v));
  if (c.kind === "pct") return `${v}%`;
  return String(v);
}
const numeric = (c: ReportColumn) => c.kind === "money" || c.kind === "qty" || c.kind === "pct";

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ r?: string; period?: string; from?: string; to?: string }> }) {
  await requireMember();
  const sp = await searchParams;
  const supabase = await createClient();
  const settings = await getSettings(supabase);
  const period = resolvePeriod(sp, todayISO(), settings.fy_start_month);
  const id = isReportId(sp.r) ? sp.r : "sales";
  const report = await loadReport(supabase, id, period);
  const q = periodQuery(period);

  return (
    <>
      <PageHeader title="Reports & export" description={`${period.label}: ${formatDate(period.from)} – ${formatDate(period.to)}. Download any report for Excel, Google Sheets or your CA.`} />
      <div className="mb-4"><PeriodFilter period={period} action="/reports" hidden={{ r: id }} /></div>

      <nav className="-mx-1 mb-4 flex gap-1 overflow-x-auto pb-1" aria-label="Reports">
        {REPORT_IDS.map((r) => (
          <Link
            key={r}
            href={`/reports?r=${r}&${q}`}
            aria-current={r === id ? "page" : undefined}
            className={cn("shrink-0 rounded-lg px-3 py-2 text-sm", r === id ? "bg-navy-700 text-white" : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50")}
          >
            {REPORTS[r].short}
          </Link>
        ))}
      </nav>

      <Card>
        <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-semibold text-slate-900">{report.title}</h2>
            <p className="text-sm text-slate-500">{report.description}</p>
          </div>
          <div className="flex shrink-0 gap-2">
            <a href={`/reports/export?r=${id}&${q}&format=xlsx`} className={buttonClass("primary", "sm")} download>Download Excel</a>
            <a href={`/reports/export?r=${id}&${q}&format=csv`} className={buttonClass("secondary", "sm")} download>CSV</a>
          </div>
        </div>
        {report.rows.length === 0 ? (
          <EmptyState title="Nothing in this period" body="Try a different period, such as All time." />
        ) : (
          <Table>
            <thead>
              <tr>{report.columns.map((c) => <Th key={c.key} className={cn(numeric(c) && "text-right", "whitespace-nowrap")}>{c.label}</Th>)}</tr>
            </thead>
            <tbody>
              {report.rows.map((row, i) => (
                <tr key={i}>
                  {report.columns.map((c, j) => {
                    const text = show(c, row[c.key]);
                    const link = j === 0 ? report.links?.[i] : null;
                    return (
                      <Td key={c.key} className={cn(numeric(c) ? "text-right tabular-nums whitespace-nowrap" : c.kind === "date" ? "whitespace-nowrap" : "max-w-xs truncate")} title={c.kind === "text" ? text : undefined}>
                        {link ? <Link href={link} className="font-medium text-navy-800 hover:underline">{text}</Link> : text}
                      </Td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
            {Object.keys(report.totals).length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-slate-200 font-semibold">
                  {report.columns.map((c, j) => (
                    <Td key={c.key} className={cn(numeric(c) && "text-right tabular-nums whitespace-nowrap")}>
                      {report.totals[c.key] !== undefined ? (c.kind === "qty" ? report.totals[c.key] : formatAmount(report.totals[c.key])) : j === 0 ? `Total (${report.rows.length})` : ""}
                    </Td>
                  ))}
                </tr>
              </tfoot>
            )}
          </Table>
        )}
        {report.notes.length > 0 && (
          <CardBody className="space-y-1 border-t border-slate-100 text-xs text-slate-500">
            {report.notes.map((n) => <p key={n}>{n}</p>)}
          </CardBody>
        )}
      </Card>
    </>
  );
}
