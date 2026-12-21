"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { dbError, fieldErrors, formObject, type ActionState } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";

const schema = z.object({
  order_id: z.string().optional().transform((v) => (v ? v : null)),
  expense_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the date."),
  category: z.string().trim().min(1, "Choose a category."),
  description: z.string().trim().min(1, "Say what the cost was for."),
  amount_inr: z.string().trim().refine((v) => Number.isFinite(Number(v)) && Number(v) > 0, "Enter an amount above ₹0."),
});

/** Overheads need the "Invoices & payments" permission (owner always has it), like other money records. */
export async function addOverhead(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireMember();
  const parsed = schema.safeParse(formObject(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message, fieldErrors: fieldErrors(parsed.error) };
  const supabase = await createClient();
  const { error } = await supabase.from("overheads").insert(parsed.data);
  if (error) return { error: dbError(error) };
  if (parsed.data.order_id) revalidatePath(`/orders/${parsed.data.order_id}`);
  revalidatePath("/analytics");
  return { ok: true, message: "Cost added." };
}

/** Never deleted: cancelling keeps the record and removes it from profit. */
export async function cancelOverhead(id: string) {
  await requireMember();
  const supabase = await createClient();
  const { data } = await supabase.from("overheads").update({ cancelled: true }).eq("id", id).select("order_id").single();
  if (data?.order_id) revalidatePath(`/orders/${data.order_id}`);
  revalidatePath("/analytics");
}

export async function setNoLogistics(itemId: string, value: boolean) {
  await requireMember();
  const supabase = await createClient();
  const { data, error } = await supabase.from("order_items").update({ no_logistics: value }).eq("id", itemId).select("order_id").single();
  if (error) return { error: dbError(error) };
  revalidatePath(`/orders/${data.order_id}`);
  return {};
}
