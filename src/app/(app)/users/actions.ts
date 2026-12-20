"use server";
import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export async function updateMember(id: string, patch: { active?: boolean; finance?: boolean; role?: "owner" | "staff" }) {
  const me = await requireOwner();
  if (id === me.id) return { error: "You can't change your own access." };
  const supabase = await createClient();
  const { data: cur } = await supabase.from("profiles").select("permissions").eq("id", id).single();
  const update: Record<string, unknown> = {};
  if (patch.active !== undefined) update.active = patch.active;
  if (patch.role) update.role = patch.role;
  if (patch.finance !== undefined) update.permissions = { ...(cur?.permissions ?? {}), finance: patch.finance };
  const { error } = await supabase.from("profiles").update(update).eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/users");
  return {};
}
