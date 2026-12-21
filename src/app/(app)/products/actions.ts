"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { dbError, fieldErrors, formObject, optNumber, optText, type ActionState } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";

const schema = z.object({
  name: z.string().trim().min(1, "Product name is required."),
  hsn_code: z.string().trim().optional().default("").refine((v) => !v || /^\d{4,8}$/.test(v), "HSN codes are 4 to 8 digits."),
  uom: z.string().trim().min(1).max(10).default("Nos"),
  unit_weight_kg: optNumber.refine((v) => v === null || Number(v) > 0, "Weight must be more than 0."),
  url: z.string().trim().optional().default("").refine((v) => !v || /^https?:\/\//i.test(v), "Start with http:// or https://"),
  notes: optText,
});

/** Catalogue details only. Past orders and invoices keep the name and HSN they were saved with. */
export async function saveProduct(id: string, _prev: ActionState, form: FormData): Promise<ActionState> {
  await requireMember();
  const parsed = schema.safeParse(formObject(form));
  if (!parsed.success) return { error: "Please fix the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };
  const supabase = await createClient();
  const { error } = await supabase.from("products").update(parsed.data).eq("id", id);
  if (error) return { error: dbError(error) };
  revalidatePath("/products");
  revalidatePath(`/products/${id}`);
  return { ok: true, message: "Product saved." };
}

export async function setProductArchived(id: string, archived: boolean) {
  await requireMember();
  const supabase = await createClient();
  await supabase.from("products").update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", id);
  revalidatePath("/products");
  revalidatePath(`/products/${id}`);
}
