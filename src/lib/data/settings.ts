import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CompanySettings } from "@/lib/types";

export async function getSettings(supabase: SupabaseClient): Promise<CompanySettings> {
  const { data, error } = await supabase.from("company_settings").select("*").eq("id", 1).single();
  if (error || !data) throw new Error("Company settings could not be loaded.");
  return data as CompanySettings;
}
