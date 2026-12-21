import { NextResponse, type NextRequest } from "next/server";
import { getProfile } from "@/lib/auth";
import { isReportId, loadReport } from "@/lib/data/reports";
import { getSettings } from "@/lib/data/settings";
import { fileBaseName, toCsv, toXlsx } from "@/lib/reports/export";
import { resolvePeriod } from "@/lib/reports/period";
import { createClient } from "@/lib/supabase/server";
import { todayISO } from "@/lib/utils";

export async function GET(req: NextRequest) {
  const profile = await getProfile();
  if (!profile?.active) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const supabase = await createClient();

  const sp = Object.fromEntries(req.nextUrl.searchParams);
  if (!isReportId(sp.r)) return NextResponse.json({ error: "Unknown report" }, { status: 400 });
  const settings = await getSettings(supabase);
  const period = resolvePeriod(sp, todayISO(), settings.fy_start_month);
  const report = await loadReport(supabase, sp.r, period);
  const name = fileBaseName(report, period);
  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

  if (sp.format === "csv") {
    return new NextResponse(toCsv(report), {
      headers: { ...headers, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.csv"` },
    });
  }
  const buf = await toXlsx(report, period, settings.company_name || "Heartways Innovations LLP");
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      ...headers,
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}.xlsx"`,
    },
  });
}
