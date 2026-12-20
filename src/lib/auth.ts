import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { createClient } from "./supabase/server";
import type { Profile } from "./types";

/** The signed-in user's profile, or null. Cached per request. */
export const getProfile = cache(async (): Promise<Profile | null> => {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const uid = claims?.claims?.sub;
  if (!uid) return null;
  const { data } = await supabase.from("profiles").select("*").eq("id", uid).maybeSingle();
  return (data as Profile) ?? null;
});

/** For pages and server actions: an active member, or redirect. */
export async function requireMember(): Promise<Profile> {
  const p = await getProfile();
  if (!p) redirect("/login");
  if (!p.active) redirect("/pending");
  return p;
}

export async function requireOwner(): Promise<Profile> {
  const p = await requireMember();
  if (p.role !== "owner") redirect("/dashboard?denied=1");
  return p;
}

export function can(p: Profile, perm: "finance" | "settings"): boolean {
  return p.role === "owner" || Boolean(p.permissions?.[perm]);
}
