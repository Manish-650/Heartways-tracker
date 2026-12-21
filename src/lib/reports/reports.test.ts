import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import type { Report } from "@/lib/data/reports";
import { fileBaseName, toCsv, toXlsx } from "./export";
import { groupByMonth, rankBy } from "./aggregate";
import { periodQuery, resolvePeriod } from "./period";

describe("resolvePeriod", () => {
  const today = "2026-12-21";
  it("defaults to this financial year (April–March)", () => {
    expect(resolvePeriod({}, today)).toMatchObject({ key: "this_fy", from: "2026-04-01", to: "2027-03-31", label: "FY 2026-27" });
  });
  it("last financial year", () => {
    expect(resolvePeriod({ period: "last_fy" }, today)).toMatchObject({ from: "2025-04-01", to: "2026-03-31", label: "FY 2025-26" });
  });
  it("this and last month, including across a year boundary", () => {
    expect(resolvePeriod({ period: "this_month" }, today)).toMatchObject({ from: "2026-12-01", to: "2026-12-31" });
    expect(resolvePeriod({ period: "last_month" }, "2027-01-10")).toMatchObject({ from: "2026-12-01", to: "2026-12-31" });
    expect(resolvePeriod({ period: "last_month" }, "2026-03-31")).toMatchObject({ from: "2026-02-01", to: "2026-02-28" });
  });
  it("in January, this financial year is still the one that began last April", () => {
    expect(resolvePeriod({ period: "this_fy" }, "2027-01-05")).toMatchObject({ from: "2026-04-01", to: "2027-03-31" });
  });
  it("custom dates, swapped if entered backwards, and broken input ignored", () => {
    expect(resolvePeriod({ from: "2026-05-01", to: "2026-06-30" }, today)).toMatchObject({ key: "custom", from: "2026-05-01", to: "2026-06-30" });
    expect(resolvePeriod({ period: "custom", from: "2026-06-30", to: "2026-05-01" }, today)).toMatchObject({ from: "2026-05-01", to: "2026-06-30" });
    expect(resolvePeriod({ period: "custom", from: "junk" }, today)).toMatchObject({ from: "2000-01-01", to: today });
    expect(resolvePeriod({ period: "nonsense" }, today).key).toBe("this_fy");
  });
  it("round-trips through a query string", () => {
    expect(periodQuery(resolvePeriod({ period: "last_fy" }, today))).toBe("period=last_fy");
    expect(periodQuery(resolvePeriod({ from: "2026-05-01", to: "2026-06-30" }, today))).toBe("period=custom&from=2026-05-01&to=2026-06-30");
  });
});

describe("groupByMonth", () => {
  it("keeps empty months as zero and sums exactly", () => {
    const rows = [
      { date: "2026-04-08", value: "44000.10" },
      { date: "2026-04-30", value: "0.20" },
      { date: "2026-06-06", value: "1000" },
      { date: "2026-07-01", value: "5" }, // outside the range
    ];
    const b = groupByMonth(rows, "2026-04-01", "2026-06-30");
    expect(b.map((x) => [x.label, x.value.toFixed(2), x.count])).toEqual([
      ["Apr 26", "44000.30", 2],
      ["May 26", "0.00", 0],
      ["Jun 26", "1000.00", 1],
    ]);
  });
  it("an all-time range starts at the first month with data", () => {
    const b = groupByMonth([{ date: "2026-03-12", value: 1 }, { date: "2026-05-01", value: 2 }], "2000-01-01", "2026-05-31");
    expect(b.map((x) => x.month)).toEqual(["2026-03", "2026-04", "2026-05"]);
  });
  it("crosses a calendar year and caps the number of months", () => {
    const b = groupByMonth([], "2025-11-01", "2026-02-28");
    expect(b.map((x) => x.label)).toEqual(["Nov 25", "Dec 25", "Jan 26", "Feb 26"]);
    expect(groupByMonth([], "2020-01-01", "2026-12-31", 12)).toHaveLength(12);
  });
});

describe("rankBy", () => {
  it("totals by key, largest first, and folds the rest into Others", () => {
    const rows = [
      { key: "a", label: "A", value: 10, qty: 1 },
      { key: "b", label: "B", value: 30, qty: 2 },
      { key: "a", label: "A", value: 25, qty: 3 },
      { key: "c", label: "C", value: 5 },
      { key: "d", label: "D", value: 1 },
    ];
    const r = rankBy(rows, 2);
    expect(r.map((x) => [x.label, x.value.toString(), x.qty.toString()])).toEqual([
      ["A", "35", "4"],
      ["B", "30", "2"],
      ["Others (2)", "6", "0"],
    ]);
    expect(rankBy(rows, 10)).toHaveLength(4);
  });
});


const sample: Report = {
  id: "sales",
  title: "Sales register (GST)",
  description: "",
  columns: [
    { key: "no", label: "Invoice no.", kind: "text" },
    { key: "date", label: "Date", kind: "date" },
    { key: "client", label: "Client", kind: "text" },
    { key: "taxable", label: "Taxable value", kind: "money", total: true },
    { key: "qty", label: "Qty", kind: "qty", total: true },
  ],
  rows: [
    { no: "2026-27/M/03", date: "2026-04-08", client: 'Acme, "Pune"', taxable: "44000.00", qty: "2" },
    { no: "2026-27/M/04", date: "2026-05-03", client: "=HYPERLINK(\"x\")", taxable: "22800.50", qty: "1.5" },
  ],
  totals: { taxable: "66800.50", qty: "3.5" },
  notes: ["Proforma invoices are left out."],
};
const period = { key: "this_fy" as const, from: "2026-04-01", to: "2027-03-31", label: "FY 2026-27" };

describe("exports", () => {
  it("CSV: BOM, quoting, formula injection blocked, totals row", () => {
    const csv = toCsv(sample);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lines = csv.slice(1).trim().split("\r\n");
    expect(lines[0]).toBe("Invoice no.,Date,Client,Taxable value,Qty");
    expect(lines[1]).toBe('2026-27/M/03,2026-04-08,"Acme, ""Pune""",44000.00,2');
    expect(lines[2]).toBe(`2026-27/M/04,2026-05-03,"'=HYPERLINK(""x"")",22800.50,1.5`);
    expect(lines[3]).toBe("Total,,,66800.50,3.5");
  });
  it("Excel: real numbers and dates, live SUM formulas with cached totals, notes", async () => {
    const buf = await toXlsx(sample, period, "Heartways Innovations LLP");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const ws = wb.worksheets[0];
    expect(ws.getCell("A1").value).toBe("Heartways Innovations LLP — Sales register (GST)");
    expect(ws.getRow(4).values).toEqual([undefined, "Invoice no.", "Date", "Client", "Taxable value", "Qty"]);
    expect(ws.getCell("D5").value).toBe(44000);
    expect(ws.getCell("D6").value).toBe(22800.5);
    expect((ws.getCell("B5").value as Date).toISOString().slice(0, 10)).toBe("2026-04-08");
    expect(ws.getCell("C6").value).toBe("'=HYPERLINK(\"x\")");
    expect(ws.getCell("D7").value).toMatchObject({ formula: "SUM(D5:D6)", result: 66800.5 });
    expect(ws.getCell("E7").value).toMatchObject({ formula: "SUM(E5:E6)", result: 3.5 });
    expect(ws.getCell("A9").value).toBe("Proforma invoices are left out.");
  });
  it("file names are safe", () => {
    expect(fileBaseName(sample, period)).toBe("Heartways-Sales-register-2026-04-01-to-2027-03-31");
  });
});
