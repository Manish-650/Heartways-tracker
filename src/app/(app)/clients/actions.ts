"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { stateCodeFromGstin, validateGstin } from "@/lib/finance/gst";
import { dbError, fieldErrors, formObject, optText, type ActionState } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";

const schema = z
  .object({
    company_name: z.string().trim().min(1, "Company name is required."),
    contact_person: optText,
    email: z.string().trim().optional().default("").refine((v) => !v || z.email().safeParse(v).success, "Enter a valid email."),
    phone: optText,
    billing_address: optText,
    shipping_address: optText,
    city: optText,
    state: optText,
    state_code: z.string().trim().optional().default("").refine((v) => !v || /^\d{2}$/.test(v), "Two digits, e.g. 27."),
    pincode: optText,
    country: z.string().trim().optional().default("India"),
    gstin: z.string().trim().toUpperCase().optional().default(""),
    payment_terms: optText,
    payment_terms_days: z
      .string()
      .trim()
      .optional()
      .transform((v) => (v ? Number(v) : null))
      .refine((v) => v === null || (Number.isInteger(v) && v >= 0), "Whole number of days."),
    invoice_series: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,4}$/, "1–4 letters or digits, e.g. M."),
    notes: optText,
  })
  .superRefine((v, ctx) => {
    if (v.gstin) {
      const err = validateGstin(v.gstin);
      if (err) ctx.addIssue({ code: "custom", path: ["gstin"], message: err });
    }
  });

export async function saveClient(id: string | null, _prev: ActionState, form: FormData): Promise<ActionState> {
  await requireMember();
  const parsed = schema.safeParse(formObject(form));
  if (!parsed.success) return { error: "Please fix the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };
  const data = { ...parsed.data };
  // The state code is the first two digits of the GSTIN: fill it in if left blank.
  if (!data.state_code && data.gstin) data.state_code = stateCodeFromGstin(data.gstin) ?? "";
  if (!data.shipping_address) data.shipping_address = data.billing_address;

  const supabase = await createClient();
  let clientId = id;
  if (id) {
    const { error } = await supabase.from("clients").update(data).eq("id", id);
    if (error) return { error: dbError(error) };
  } else {
    // The database assigns the CL-### code in the same transaction.
    const { data: row, error } = await supabase.from("clients").insert(data).select("id").single();
    if (error) return { error: dbError(error) };
    clientId = row.id;
  }
  revalidatePath("/clients");
  redirect(`/clients/${clientId}`);
}

export async function setClientArchived(id: string, archived: boolean) {
  await requireMember();
  const supabase = await createClient();
  await supabase.from("clients").update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", id);
  revalidatePath("/clients");
  revalidatePath(`/clients/${id}`);
}
