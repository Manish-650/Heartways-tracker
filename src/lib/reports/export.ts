import ExcelJS from "exceljs";
import type { Report } from "@/lib/data/reports";
import type { Period } from "./period";

/** Spreadsheet apps run cells starting with these as formulas; prefix them so data can't become code. */
function safeText(v: string) {
  return /^[=+\-@\t\r]/.test(v) && !/^-?\d+(\.\d+)?$/.test(v) ? `'${v}` : v;
}

function csvCell(v: string) {
  const s = safeText(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function fileBaseName(report: Report, period: Period) {
  return `Heartways-${report.title.replace(/\(.*?\)/g, "").trim().replace(/[^A-Za-z0-9]+/g, "-")}-${period.from}-to-${period.to}`;
}

/** CSV for Excel/Sheets/Tally: UTF-8 with BOM (so ₹ survives in Excel), plain numbers without ₹ or commas. */
export function toCsv(report: Report): string {
  const lines = [report.columns.map((c) => csvCell(c.label)).join(",")];
  for (const row of report.rows) {
    lines.push(report.columns.map((c) => csvCell(row[c.key] === null || row[c.key] === undefined ? "" : String(row[c.key]))).join(","));
  }
  if (Object.keys(report.totals).length) {
    lines.push(report.columns.map((c, i) => csvCell(report.totals[c.key] ?? (i === 0 ? "Total" : ""))).join(","));
  }
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

const NUM_FMT: Record<string, string> = { money: "#,##0.00", qty: "#,##0.###", pct: "0.00" };

export async function toXlsx(report: Report, period: Period, companyName: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Heartways Business Tracker";
  wb.created = new Date();
  const ws = wb.addWorksheet(report.title.slice(0, 31).replace(/[\\/?*[\]:]/g, ""), { views: [{ state: "frozen", ySplit: 4 }] });

  ws.addRow([`${companyName} — ${report.title}`]).font = { bold: true, size: 13 };
  ws.addRow([`${period.from} to ${period.to}`]).font = { color: { argb: "FF64748B" } };
  ws.addRow([]);
  const header = ws.addRow(report.columns.map((c) => c.label));
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.eachCell((cell) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A5F" } };
    cell.alignment = { vertical: "middle", wrapText: true };
  });

  for (const row of report.rows) {
    const r = ws.addRow(
      report.columns.map((c) => {
        const v = row[c.key];
        if (v === null || v === undefined || v === "") return null;
        if (c.kind === "money" || c.kind === "qty" || c.kind === "pct") return Number(v);
        if (c.kind === "date") {
          const [y, m, d] = String(v).split("-").map(Number);
          return new Date(Date.UTC(y, m - 1, d));
        }
        return safeText(String(v));
      }),
    );
    report.columns.forEach((c, i) => {
      const cell = r.getCell(i + 1);
      if (NUM_FMT[c.kind]) cell.numFmt = NUM_FMT[c.kind];
      if (c.kind === "date") cell.numFmt = "dd-mmm-yyyy";
    });
  }

  if (Object.keys(report.totals).length) {
    const first = 5;
    const last = 4 + report.rows.length;
    const r = ws.addRow(report.columns.map((c, i) => (i === 0 ? "Total" : null)));
    r.font = { bold: true };
    report.columns.forEach((c, i) => {
      if (!c.total) return;
      const cell = r.getCell(i + 1);
      const col = ws.getColumn(i + 1).letter;
      // A live formula, with the value we computed cached so it shows even before Excel recalculates.
      cell.value = report.rows.length ? { formula: `SUM(${col}${first}:${col}${last})`, result: Number(report.totals[c.key]) } : 0;
      cell.numFmt = NUM_FMT[c.kind] ?? NUM_FMT.money;
      cell.border = { top: { style: "thin" } };
    });
  }

  if (report.notes.length) {
    ws.addRow([]);
    for (const n of report.notes) ws.addRow([n]).font = { italic: true, color: { argb: "FF64748B" } };
  }

  report.columns.forEach((c, i) => {
    const longest = Math.max(c.label.length, ...report.rows.map((r) => String(r[c.key] ?? "").length));
    ws.getColumn(i + 1).width = Math.min(c.kind === "text" ? 60 : 18, Math.max(10, longest + 2));
  });

  return Buffer.from(await wb.xlsx.writeBuffer());
}
