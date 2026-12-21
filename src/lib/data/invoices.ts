import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSettings } from "@/lib/data/settings";
import { STATE_CODES, taxTypeFor, type TaxType } from "@/lib/finance/gst";
import { d, sum } from "@/lib/finance/money";
import { addDays, type EditableLine } from "@/lib/invoice";
import type { Client, OrderItem } from "@/lib/types";
import { todayISO } from "@/lib/utils";

export interface InvoiceRecord {
  id: string;
  invoice_no: string | null;
  series: string;
  fy: string | null;
  kind: "tax_invoice" | "proforma";
  order_id: string;
  client_id: string;
  invoice_date: string;
  date_of_supply: string | null;
  due_date: string | null;
  place_of_supply: string;
  place_of_supply_state_code: string;
  tax_type: TaxType;
  reverse_charge: boolean;
  transport_mode: string;
  vehicle_no: string;
  freight_inr: string;
  freight_taxable: boolean;
  advance_inr: string;
  seller_snapshot: Record<string, string>;
  buyer_snapshot: Record<string, string>;
  consignee_snapshot: Record<string, string>;
  amount: string;
  discount: string;
  taxable_amount: string;
  cgst: string;
  sgst: string;
  igst: string;
  total: string;
  payment_terms: string;
  terms: string;
  notes: string;
  status: "draft" | "issued" | "sent" | "cancelled";
  issued_at: string | null;
  sent_at: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  imported: boolean;
  source_file: string | null;
}

export interface InvoiceLineRecord {
  id: string;
  order_item_id: string | null;
  line_no: number;
  description: string;
  hsn_code: string;
  uom: string;
  quantity: string;
  rate: string;
  amount: string;
  discount: string;
  taxable_amount: string;
  gst_rate: string;
  cgst: string;
  sgst: string;
  igst: string;
  total: string;
}

/** Sensible starting values for a new invoice on an order: the quantities not yet invoiced, the client's terms, any advance received. */
export async function loadInvoiceDefaults(supabase: SupabaseClient, orderId: string, kind: "tax_invoice" | "proforma") {
  const [{ data: order }, settings] = await Promise.all([
    supabase.from("orders").select("id, order_no, client_id, client:clients(*)").eq("id", orderId).maybeSingle(),
    getSettings(supabase),
  ]);
  if (!order) return null;
  const client = order.client as unknown as Client;
  const [{ data: items }, { data: invs }] = await Promise.all([
    supabase.from("order_items").select("*").eq("order_id", orderId).order("line_no"),
    supabase.from("invoices").select("id, kind, status, advance_inr").eq("order_id", orderId).neq("status", "cancelled"),
  ]);
  const taxInvIds = (invs ?? []).filter((i) => i.kind === "tax_invoice").map((i) => i.id);
  const proformaIds = (invs ?? []).filter((i) => i.kind === "proforma" && i.status !== "draft").map((i) => i.id);
  const [{ data: invoicedLines }, { data: proformaPays }] = await Promise.all([
    taxInvIds.length ? supabase.from("invoice_lines").select("order_item_id, quantity").in("invoice_id", taxInvIds) : Promise.resolve({ data: [] as { order_item_id: string; quantity: string }[] }),
    proformaIds.length ? supabase.from("payments").select("amount").in("invoice_id", proformaIds) : Promise.resolve({ data: [] as { amount: string }[] }),
  ]);
  const advanceUsed = sum((invs ?? []).filter((i) => i.kind === "tax_invoice").map((i) => i.advance_inr));
  const advanceAvailable = sum((proformaPays ?? []).map((p) => p.amount)).minus(advanceUsed);

  const lines: EditableLine[] = ((items ?? []) as OrderItem[])
    .map((it) => {
      const done = sum((invoicedLines ?? []).filter((l) => l.order_item_id === it.id).map((l) => l.quantity));
      const qty = kind === "proforma" ? d(it.quantity) : d(it.quantity).minus(done);
      return {
        order_item_id: it.id,
        description: it.product_name,
        hsn_code: it.hsn_code ?? "",
        uom: it.uom || "Nos",
        quantity: qty.toString(),
        rate: d(it.unit_price_inr).toFixed(2),
        discount: "0",
        gst_rate: d(settings.default_gst_rate).toString(),
      };
    })
    .filter((l) => d(l.quantity).gt(0));

  const today = todayISO();
  const state = client.state || STATE_CODES[client.state_code ?? ""] || "";
  return {
    order: { id: order.id, order_no: order.order_no },
    client,
    settings,
    lines,
    defaults: {
      kind,
      invoice_date: today,
      date_of_supply: kind === "tax_invoice" ? today : "",
      due_date: client.payment_terms_days != null ? addDays(today, client.payment_terms_days) : settings.default_payment_days ? addDays(today, settings.default_payment_days) : "",
      place_of_supply: state ? `${state}${client.state_code ? ` (${client.state_code})` : ""}` : client.city ?? "",
      place_of_supply_state_code: client.state_code ?? "",
      tax_type: taxTypeFor(settings.state_code, client.state_code) ?? "inter_state",
      reverse_charge: false,
      transport_mode: settings.default_transport_mode,
      vehicle_no: "NA",
      freight_inr: "0",
      freight_taxable: true,
      advance_inr: kind === "tax_invoice" && advanceAvailable.gt(0) ? advanceAvailable.toFixed(2) : "0",
      payment_terms: client.payment_terms || settings.default_payment_terms,
      terms: settings.invoice_terms,
      notes: "",
      ship_to_billing: true,
    },
  };
}
