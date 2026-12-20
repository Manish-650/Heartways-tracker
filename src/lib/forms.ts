import { z } from "zod";

export type ActionState = { error?: string; fieldErrors?: Record<string, string>; ok?: boolean; message?: string };

export function fieldErrors(err: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of err.issues) {
    const k = issue.path.join(".");
    if (!out[k]) out[k] = issue.message;
  }
  return out;
}

/** FormData -> plain object (strings only; repeated keys keep the last value). */
export function formObject(form: FormData): Record<string, string> {
  const o: Record<string, string> = {};
  form.forEach((v, k) => {
    if (typeof v === "string") o[k] = v;
  });
  return o;
}

export const optText = z.string().trim().optional().default("");
export const optDate = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || /^\d{4}-\d{2}-\d{2}$/.test(v), "Use a valid date.");
export const reqDate = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a date.");
export const optNumber = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || (!isNaN(Number(v)) && Number(v) >= 0), "Enter a valid number.");

/** Turn a Postgres error into something a person can act on. */
export function dbError(e: { message: string; code?: string; details?: string } | null): string {
  if (!e) return "Something went wrong.";
  if (e.code === "23505") {
    if (e.message.includes("clients_series_unique")) return "Another client already uses this invoice series letter.";
    if (e.message.includes("suppliers_name_unique")) return "A supplier with this name and marketplace already exists.";
    return "This record already exists.";
  }
  if (e.code === "42501" || e.message.includes("row-level security")) return "You don't have permission to do that.";
  if (e.code === "23503") return "This record is still used elsewhere, so it can't be removed.";
  return e.message;
}
