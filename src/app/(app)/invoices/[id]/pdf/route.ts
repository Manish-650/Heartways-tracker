import { NextResponse, type NextRequest } from "next/server";
import { getProfile } from "@/lib/auth";
import type { InvoiceLineRecord, InvoiceRecord } from "@/lib/data/invoices";
import { buildInvoiceView } from "@/lib/invoice-view";
import { renderInvoicePdf } from "@/lib/pdf/invoice-pdf";
import { createClient } from "@/lib/supabase/server";

/** GET /invoices/:id/pdf → the invoice as a PDF (signed-in members only; RLS applies to the reads). */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const profile = await getProfile();
  if (!profile?.active) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { id } = await params;
  const supabase = await createClient();
  const [{ data: inv }, { data: lines }] = await Promise.all([
    supabase.from("invoices").select("*").eq("id", id).maybeSingle(),
    supabase.from("invoice_lines").select("*").eq("invoice_id", id).order("line_no"),
  ]);
  if (!inv) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const v = buildInvoiceView(inv as InvoiceRecord, (lines ?? []) as InvoiceLineRecord[]);
  const pdf = await renderInvoicePdf(v);
  const name = `${(inv.invoice_no ?? `draft-${id.slice(0, 8)}`).replace(/\//g, "_")}.pdf`;
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="${name}"`,
      "cache-control": "private, no-store",
    },
  });
}
