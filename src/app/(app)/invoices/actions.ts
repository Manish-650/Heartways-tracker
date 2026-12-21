"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { can, requireMember } from "@/lib/auth";
import { getSettings } from "@/lib/data/settings";
import { STATE_CODES } from "@/lib/finance/gst";
import { d } from "@/lib/finance/money";
import { dbError, type ActionState } from "@/lib/forms";
import { computeInvoice, type Party, type SellerSnapshot } from "@/lib/invoice";
import { createClient } from "@/lib/supabase/server";
import type { Client } from "@/lib/types";
import { syncOrderStatus } from "../orders/actions";
import { todayISO } from "@/lib/utils";

const money = (msg: string) => z.union([z.string(), z.number()]).transform((v) => String(v ?? "").trim() || "0").refine((v) => Number.isFinite(Number(v)) && Number(v) >= 0, msg);
const optDate = z.string().optional().nullable().transform((v) => (v ? v : null));

const lineSchema = z.object({
  order_item_id: z.string().uuid().nullable().optional().transform((v) => v ?? null),
  description: z.string().trim().min(1, "Every line needs a description."),
  hsn_code: z.string().trim().optional().default("").refine((v) => !v || /^\d{4,8}$/.test(v), "HSN/SAC is 4–8 digits."),
  uom: z.string().trim().optional().default("Nos"),
  quantity: z.union([z.string(), z.number()]).transform(String).refine((v) => Number(v) > 0, "Quantity must be more than 0."),
  rate: money("Enter a valid rate."),
  discount: money("Enter a valid discount."),
  gst_rate: money("Enter a GST rate.").refine((v) => Number(v) <= 100, "GST rate can't exceed 100%."),
});

const schema = z.object({
  order_id: z.string().uuid(),
  kind: z.enum(["tax_invoice", "proforma"]),
  invoice_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the invoice date."),
  date_of_supply: optDate,
  due_date: optDate,
  place_of_supply: z.string().trim().min(1, "Enter the place of supply."),
  place_of_supply_state_code: z.string().trim().refine((v) => !v || /^\d{2}$/.test(v), "State code is 2 digits."),
  tax_type: z.enum(["inter_state", "intra_state", "none"]),
  reverse_charge: z.boolean().default(false),
  transport_mode: z.string().trim().optional().default(""),
  vehicle_no: z.string().trim().optional().default(""),
  freight_inr: money("Enter a valid freight amount."),
  freight_taxable: z.boolean().default(true),
  advance_inr: money("Enter a valid advance."),
  payment_terms: z.string().trim().optional().default(""),
  terms: z.string().trim().optional().default(""),
  notes: z.string().trim().optional().default(""),
  ship_to_billing: z.boolean().default(true),
  lines: z.array(lineSchema).min(1, "Add at least one line."),
});
export type InvoicePayload = z.input<typeof schema>;

function party(c: Client, shipping = false): Party {
  return {
    name: c.company_name,
    address: (shipping ? c.shipping_address || c.billing_address : c.billing_address) ?? "",
    city: c.city ?? "",
    state: c.state || STATE_CODES[c.state_code ?? ""] || "",
    state_code: c.state_code ?? "",
    pincode: c.pincode ?? "",
    gstin: c.gstin ?? "",
    phone: c.phone ?? "",
  };
}

async function guardFinance() {
  const p = await requireMember();
  if (!can(p, "finance")) throw new Error("You don't have permission to manage invoices and payments.");
  return p;
}

export async function saveInvoice(invoiceId: string | null, _prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    await guardFinance();
  } catch (e) {
    return { error: (e as Error).message };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(String(form.get("payload") ?? "{}"));
  } catch {
    return { error: "The form data was unreadable. Please try again." };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const fe: Record<string, string> = {};
    parsed.error.issues.forEach((i) => (fe[i.path.join(".")] ??= i.message));
    return { error: parsed.error.issues[0].message, fieldErrors: fe };
  }
  const v = parsed.data;
  const supabase = await createClient();
  const [{ data: order }, settings] = await Promise.all([
    supabase.from("orders").select("id, client_id, client:clients(*)").eq("id", v.order_id).single(),
    getSettings(supabase),
  ]);
  if (!order) return { error: "Order not found." };
  const client = order.client as unknown as Client;

  // Every figure is recomputed here from the lines, never taken from the browser.
  const calc = computeInvoice(v.lines, v.tax_type, v.freight_inr, v.freight_taxable, settings.default_gst_rate);
  if (d(v.advance_inr).gt(calc.totals.total)) return { error: "The advance can't be more than the invoice total." };

  const seller: SellerSnapshot = {
    name: settings.company_name, address: settings.address, city: settings.city, state: settings.state, state_code: settings.state_code,
    pincode: settings.pincode, gstin: settings.gstin, pan: settings.pan, phone: settings.phone, email: settings.email,
    bank_name: settings.bank_name, bank_account_name: settings.bank_account_name, bank_account_no: settings.bank_account_no,
    bank_ifsc: settings.bank_ifsc, bank_branch: settings.bank_branch, payable_at: settings.payable_at,
    logo_url: settings.logo_url, signature_url: settings.signature_url,
  };
  const payload = {
    series: client.invoice_series,
    order_id: v.order_id,
    client_id: order.client_id,
    kind: v.kind,
    invoice_date: v.invoice_date,
    date_of_supply: v.date_of_supply,
    due_date: v.due_date,
    place_of_supply: v.place_of_supply,
    place_of_supply_state_code: v.place_of_supply_state_code,
    tax_type: v.tax_type,
    reverse_charge: v.reverse_charge,
    transport_mode: v.transport_mode,
    vehicle_no: v.vehicle_no,
    freight_inr: d(v.freight_inr).toFixed(2),
    freight_taxable: v.freight_taxable,
    advance_inr: d(v.advance_inr).toFixed(2),
    seller_snapshot: seller,
    buyer_snapshot: party(client),
    consignee_snapshot: party(client, !v.ship_to_billing),
    payment_terms: v.payment_terms,
    terms: v.terms,
    notes: v.notes,
    ...calc.header,
    lines: calc.rows,
  };
  const { data, error } = await supabase.rpc("save_invoice_draft", { p_invoice_id: invoiceId, p: payload });
  if (error) return { error: dbError(error) };
  revalidatePath("/invoices");
  revalidatePath(`/orders/${v.order_id}`);
  redirect(`/invoices/${data as string}`);
}

async function afterChange(invoiceId: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("invoices").select("order_id").eq("id", invoiceId).single();
  if (data) {
    await syncOrderStatus(data.order_id);
    revalidatePath(`/orders/${data.order_id}`);
  }
  revalidatePath(`/invoices/${invoiceId}`);
  revalidatePath("/invoices");
  revalidatePath("/payments");
  revalidatePath("/dashboard");
}

export async function issueInvoice(id: string): Promise<{ error?: string; number?: string }> {
  try {
    await guardFinance();
  } catch (e) {
    return { error: (e as Error).message };
  }
  const supabase = await createClient();
  const settings = await getSettings(supabase);
  if (!settings.gstin || !settings.bank_account_no) return { error: "Fill in your GSTIN and bank details in Settings before issuing invoices." };
  const { data, error } = await supabase.rpc("issue_invoice", { p_invoice_id: id });
  if (error) return { error: dbError(error) };
  await afterChange(id);
  return { number: data as string };
}

export async function markInvoiceSent(id: string, date: string): Promise<{ error?: string }> {
  try {
    await guardFinance();
  } catch (e) {
    return { error: (e as Error).message };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "Enter the date it was sent." };
  const supabase = await createClient();
  const { error } = await supabase.from("invoices").update({ status: "sent", sent_at: `${date}T12:00:00+05:30` }).eq("id", id).in("status", ["issued", "sent"]);
  if (error) return { error: dbError(error) };
  await afterChange(id);
  return {};
}

export async function cancelInvoice(id: string, reason: string): Promise<{ error?: string }> {
  try {
    await guardFinance();
  } catch (e) {
    return { error: (e as Error).message };
  }
  if (!reason.trim()) return { error: "Give a reason for cancelling." };
  const supabase = await createClient();
  const { error } = await supabase.from("invoices").update({ status: "cancelled", cancelled_at: new Date().toISOString(), cancel_reason: reason.trim() }).eq("id", id);
  if (error) return { error: dbError(error) };
  await afterChange(id);
  return {};
}

const paymentSchema = z.object({
  invoice_id: z.string().uuid(),
  payment_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the date the money arrived."),
  amount: z.string().trim().refine((v) => Number.isFinite(Number(v)) && Number(v) > 0, "Enter the amount received."),
  method: z.string().trim().optional().default(""),
  reference: z.string().trim().optional().default(""),
  notes: z.string().trim().optional().default(""),
});

export async function recordPayment(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    await guardFinance();
  } catch (e) {
    return { error: (e as Error).message };
  }
  const parsed = paymentSchema.safeParse(Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)])));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const supabase = await createClient();
  const { error } = await supabase.from("payments").insert({ ...parsed.data, kind: "payment" });
  if (error) return { error: dbError(error) };
  await afterChange(parsed.data.invoice_id);
  return { ok: true, message: "Payment recorded." };
}

/** Payments are never edited or deleted: a mistake is undone with a reversal entry. */
export async function reversePayment(paymentId: string, reason: string): Promise<{ error?: string }> {
  try {
    await guardFinance();
  } catch (e) {
    return { error: (e as Error).message };
  }
  const supabase = await createClient();
  const { data: p } = await supabase.from("payments").select("*").eq("id", paymentId).single();
  if (!p) return { error: "Payment not found." };
  if (p.kind !== "payment") return { error: "Only payments can be reversed." };
  const { data: already } = await supabase.from("payments").select("id").eq("reverses_payment_id", paymentId);
  if (already?.length) return { error: "This payment was already reversed." };
  const { error } = await supabase.from("payments").insert({
    invoice_id: p.invoice_id, amount: -Number(p.amount), kind: "reversal", reverses_payment_id: p.id,
    payment_date: todayISO(), method: p.method, reference: p.reference, notes: reason.trim() || "Reversed",
  });
  if (error) return { error: dbError(error) };
  await afterChange(p.invoice_id);
  return {};
}
