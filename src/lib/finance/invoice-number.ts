/**
 * Financial year label for a date, e.g. 6 Dec 2026 -> "2026-27" (Indian FY starts in April by default).
 */
export function financialYear(date: Date | string, fyStartMonth = 4): string {
  const dt = typeof date === "string" ? new Date(`${date.slice(0, 10)}T00:00:00Z`) : date;
  const y = dt.getUTCFullYear();
  const m = dt.getUTCMonth() + 1;
  const start = m >= fyStartMonth ? y : y - 1;
  if (fyStartMonth === 1) return String(start);
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** First and last day of the FY that contains `date`, as YYYY-MM-DD. */
export function financialYearRange(date: Date | string, fyStartMonth = 4): { from: string; to: string } {
  const label = financialYear(date, fyStartMonth);
  const start = Number(label.slice(0, 4));
  const from = new Date(Date.UTC(start, fyStartMonth - 1, 1));
  const to = new Date(Date.UTC(start + 1, fyStartMonth - 1, 0));
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
}

/** "2026-27/M/18": the format on Heartways' existing invoices. Pattern tokens: {FY} {SERIES} {SEQ}. */
export function formatInvoiceNumber(fy: string, series: string, seq: number, pattern = "{FY}/{SERIES}/{SEQ}", pad = 0): string {
  return pattern
    .replace("{FY}", fy)
    .replace("{SERIES}", series)
    .replace("{SEQ}", pad > 0 ? String(seq).padStart(pad, "0") : String(seq));
}

/** GST rules cap invoice numbers at 16 characters, using only letters, digits, "-" and "/". */
export function validateInvoiceNumber(no: string): string | null {
  if (no.length > 16) return "Invoice number must be 16 characters or fewer.";
  if (!/^[A-Za-z0-9/-]+$/.test(no)) return "Invoice number may only contain letters, digits, '-' and '/'.";
  return null;
}
