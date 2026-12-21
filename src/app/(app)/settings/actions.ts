"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireOwner } from "@/lib/auth";
import { validateGstin } from "@/lib/finance/gst";
import { dbError, fieldErrors, formObject, optText, type ActionState } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";

// An uploaded image (stored as a data: URL) or a plain https link. Nothing else can end up in an <img src>.
const imageText = z
  .string()
  .trim()
  .optional()
  .default("")
  .refine((v) => !v || /^https:\/\/[^\s"'<>]+$/i.test(v) || /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v), "Upload a PNG, JPG or WebP image.")
  .refine((v) => v.length <= 300_000, "That image is too large. Upload a smaller one.");

const schema = z
  .object({
    company_name: z.string().trim().min(1, "Company name is required."),
    address: optText,
    city: optText,
    state: optText,
    state_code: z.string().trim().optional().default("").refine((v) => !v || /^\d{2}$/.test(v), "Two digits, e.g. 03."),
    pincode: optText,
    gstin: z.string().trim().toUpperCase().optional().default(""),
    pan: z.string().trim().toUpperCase().optional().default(""),
    phone: optText,
    email: optText,
    logo_url: imageText,
    signature_url: imageText,
    bank_name: optText,
    bank_account_name: optText,
    bank_account_no: z.string().trim().optional().default("").refine((v) => !v || /^\d{6,20}$/.test(v), "Digits only."),
    bank_ifsc: z.string().trim().toUpperCase().optional().default("").refine((v) => !v || /^[A-Z]{4}0[A-Z0-9]{6}$/.test(v), "IFSC looks wrong (e.g. ABCD0123456)."),
    bank_branch: optText,
    payable_at: optText,
    default_gst_rate: z.coerce.number().min(0).max(100),
    fy_start_month: z.coerce.number().int().min(1).max(12),
    invoice_number_pattern: z.string().trim().refine((v) => v.includes("{SEQ}"), "Must contain {SEQ}."),
    invoice_seq_padding: z.coerce.number().int().min(0).max(6),
    invoice_terms: optText,
    default_payment_terms: optText,
    default_payment_days: z.coerce.number().int().min(0).max(365),
    default_transport_mode: optText,
    invoice_number_reset_yearly: z.enum(["true", "false"]).transform((v) => v === "true"),
  })
  .superRefine((v, ctx) => {
    if (v.gstin) {
      const e = validateGstin(v.gstin);
      if (e) ctx.addIssue({ code: "custom", path: ["gstin"], message: e });
      else if (v.state_code && v.gstin.slice(0, 2) !== v.state_code)
        ctx.addIssue({ code: "custom", path: ["state_code"], message: `GSTIN starts with ${v.gstin.slice(0, 2)}; state code should match.` });
    }
  });

export async function saveSettings(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireOwner();
  const parsed = schema.safeParse(formObject(form));
  if (!parsed.success) return { error: "Please fix the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };
  const supabase = await createClient();
  const { error } = await supabase.from("company_settings").update(parsed.data).eq("id", 1);
  if (error) return { error: dbError(error) };
  revalidatePath("/", "layout");
  return { ok: true, message: "Settings saved." };
}

export async function setSeriesNumber(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireOwner();
  const parsed = z
    .object({
      series: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,4}$/, "1–4 letters or digits."),
      fy: z.string().trim().toUpperCase().regex(/^(ALL|\d{4}(-\d{2})?)$/, "ALL, or a year like 2026-27."),
      last_number: z.coerce.number().int().min(0, "Can't be negative."),
    })
    .safeParse(formObject(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const supabase = await createClient();
  let iq = supabase.from("invoices").select("seq").eq("series", parsed.data.series).not("seq", "is", null);
  if (parsed.data.fy !== "ALL") iq = iq.eq("fy", parsed.data.fy);
  const { data: issued } = await iq.order("seq", { ascending: false }).limit(1);
  const maxIssued = issued?.[0]?.seq ?? 0;
  if (parsed.data.last_number < maxIssued)
    return { error: `Invoice number ${maxIssued} has already been issued in this series, so the counter can't go below it.` };
  const { error } = await supabase.from("invoice_series").upsert(parsed.data);
  if (error) return { error: dbError(error) };
  revalidatePath("/settings");
  return { ok: true, message: `Next ${parsed.data.series} invoice${parsed.data.fy === "ALL" ? "" : ` in ${parsed.data.fy}`} will be number ${parsed.data.last_number + 1}.` };
}
