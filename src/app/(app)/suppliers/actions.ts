"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { dbError, fieldErrors, formObject, optText, type ActionState } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";

const schema = z.object({
  name: z.string().trim().min(1, "Supplier name is required."),
  marketplace: z.enum(["amazon_com", "amazon_in", "alibaba", "aliexpress", "ebay", "other"]),
  country: optText,
  website: z.string().trim().optional().default("").refine((v) => !v || /^https?:\/\//i.test(v), "Start with http:// or https://"),
  contact_name: optText,
  email: z.string().trim().optional().default("").refine((v) => !v || z.email().safeParse(v).success, "Enter a valid email."),
  phone: optText,
  notes: optText,
});

export async function saveSupplier(id: string | null, _prev: ActionState, form: FormData): Promise<ActionState> {
  await requireMember();
  const parsed = schema.safeParse(formObject(form));
  if (!parsed.success) return { error: "Please fix the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };
  const supabase = await createClient();
  let sid = id;
  if (id) {
    const { error } = await supabase.from("suppliers").update(parsed.data).eq("id", id);
    if (error) return { error: dbError(error) };
  } else {
    const { data, error } = await supabase.from("suppliers").insert(parsed.data).select("id").single();
    if (error) return { error: dbError(error) };
    sid = data.id;
  }
  revalidatePath("/suppliers");
  redirect(`/suppliers/${sid}`);
}

export async function setSupplierArchived(id: string, archived: boolean) {
  await requireMember();
  const supabase = await createClient();
  await supabase.from("suppliers").update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", id);
  revalidatePath("/suppliers");
  revalidatePath(`/suppliers/${id}`);
}
