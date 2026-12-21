"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { loadOrderFinancials } from "@/lib/data/financials";
import { dbError, type ActionState } from "@/lib/forms";
import { ORDER_STATUSES } from "@/lib/finance/status";
import { createClient } from "@/lib/supabase/server";
import type { Order } from "@/lib/types";

const num = (msg: string) => z.union([z.number(), z.string()]).transform((v) => (v === "" ? NaN : Number(v))).refine((v) => Number.isFinite(v), msg);
const optNum = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((v) => (v === "" || v === null || v === undefined ? null : Number(v)))
  .refine((v) => v === null || (Number.isFinite(v) && v > 0), "Weight must be more than 0.");
const optDate = z.string().optional().nullable().transform((v) => (v ? v : null));

const itemSchema = z.object({
  id: z.string().uuid().nullable().optional(),
  product_id: z.string().uuid().nullable().optional(),
  product_name: z.string().trim().min(1, "Product name is required."),
  product_url: z.string().trim().optional().default("").refine((v) => !v || /^https?:\/\//i.test(v), "URL must start with http:// or https://"),
  image_url: z.string().trim().optional().default(""),
  description: z.string().trim().optional().default(""),
  marketplace: z.string().optional().nullable(),
  hsn_code: z.string().trim().optional().default("").refine((v) => !v || /^\d{4,8}$/.test(v), "HSN code is 4–8 digits."),
  uom: z.string().trim().optional().default("Nos"),
  quantity: num("Enter a quantity.").refine((v) => v > 0, "Quantity must be more than 0."),
  unit_price_inr: num("Enter the quoted price.").refine((v) => v >= 0, "Price can't be negative."),
  unit_weight_kg: optNum,
  expected_delivery_date: optDate,
  notes: z.string().trim().optional().default(""),
});

const orderSchema = z.object({
  client_id: z.string().uuid("Choose a client."),
  order_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the order date."),
  expected_delivery_date: optDate,
  notes: z.string().trim().optional().default(""),
  quotation_confirmed: z.boolean().optional().default(false),
  items: z.array(itemSchema).min(1, "Add at least one product."),
});

export type OrderPayload = z.input<typeof orderSchema>;

/** Recompute the status from the records unless someone set it manually. Called after every change to an order. */
export async function syncOrderStatus(orderId: string) {
  await requireMember();
  const supabase = await createClient();
  const { data } = await supabase.from("orders").select("*").eq("id", orderId).single();
  if (!data || data.status_overridden) return;
  const [f] = await loadOrderFinancials(supabase, [data as Order]);
  if (f && f.suggestedStatus !== data.status) {
    await supabase
      .from("orders")
      .update({ status: f.suggestedStatus, completed_at: f.suggestedStatus === "completed" ? new Date().toISOString() : null })
      .eq("id", orderId);
  }
}

export async function saveOrder(orderId: string | null, _prev: ActionState, form: FormData): Promise<ActionState> {
  await requireMember();
  let raw: unknown;
  try {
    raw = JSON.parse(String(form.get("payload") ?? "{}"));
  } catch {
    return { error: "The form data was unreadable. Please try again." };
  }
  const parsed = orderSchema.safeParse(raw);
  if (!parsed.success) {
    const fe: Record<string, string> = {};
    parsed.error.issues.forEach((i) => {
      const k = i.path.join(".");
      if (!fe[k]) fe[k] = i.message;
    });
    return { error: "Please fix the highlighted fields.", fieldErrors: fe };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_order", { p_order_id: orderId, p: parsed.data });
  if (error) {
    if (error.message.includes("foreign key")) return { error: "A product you removed already has purchases, shipments or an invoice, so it can't be removed. Nothing was saved." };
    return { error: dbError(error) };
  }
  const id = data as string;
  await syncOrderStatus(id);
  revalidatePath("/orders");
  revalidatePath(`/orders/${id}`);
  redirect(`/orders/${id}`);
}

export async function setQuotationConfirmed(orderId: string, confirmed: boolean) {
  await requireMember();
  const supabase = await createClient();
  await supabase.from("orders").update({ quotation_confirmed: confirmed }).eq("id", orderId);
  await syncOrderStatus(orderId);
  revalidatePath(`/orders/${orderId}`);
}

export async function cancelOrder(orderId: string, reason: string) {
  await requireMember();
  const supabase = await createClient();
  const { data: inv } = await supabase.from("invoices").select("id").eq("order_id", orderId).in("status", ["issued", "sent"]);
  if (inv && inv.length) return { error: "Cancel the order's invoices first." };
  const { data: o } = await supabase.from("orders").select("notes").eq("id", orderId).single();
  const notes = [o?.notes, reason ? `Cancelled: ${reason}` : "Cancelled"].filter(Boolean).join("\n");
  await supabase.from("orders").update({ status: "cancelled", cancelled_at: new Date().toISOString(), notes }).eq("id", orderId);
  revalidatePath(`/orders/${orderId}`);
  revalidatePath("/orders");
  return {};
}

export async function reopenOrder(orderId: string) {
  await requireMember();
  const supabase = await createClient();
  await supabase.from("orders").update({ cancelled_at: null, status_overridden: false, status: "order_received" }).eq("id", orderId);
  await syncOrderStatus(orderId);
  revalidatePath(`/orders/${orderId}`);
}

/** Manual status correction. Recorded in the audit log; "auto" hands control back to the calculated status. */
export async function overrideStatus(orderId: string, status: string) {
  await requireMember();
  const supabase = await createClient();
  if (status === "auto") {
    await supabase.from("orders").update({ status_overridden: false }).eq("id", orderId);
    await syncOrderStatus(orderId);
  } else if ((ORDER_STATUSES as readonly string[]).includes(status)) {
    await supabase.from("orders").update({ status, status_overridden: true }).eq("id", orderId);
  }
  revalidatePath(`/orders/${orderId}`);
  revalidatePath("/orders");
}

/** Imported orders start as "costs not entered"; switch off once purchases/shipping are recorded. */
export async function setCostsNotEntered(orderId: string, value: boolean) {
  await requireMember();
  const supabase = await createClient();
  await supabase.from("orders").update({ costs_not_entered: value }).eq("id", orderId);
  revalidatePath(`/orders/${orderId}`);
  revalidatePath("/analytics");
  revalidatePath("/dashboard");
}
