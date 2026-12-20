"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireMember, requireOwner } from "@/lib/auth";
import { allocateByWeight } from "@/lib/finance/allocation";
import { dbError, type ActionState } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";
import { syncOrderStatus } from "../orders/actions";

const optDate = z.string().optional().nullable().transform((v) => (v ? v : null));
const schema = z.object({
  provider: z.string().trim().min(1, "Enter the logistics company."),
  total_cost_inr: z.union([z.string(), z.number()]).transform((v) => Number(v)).refine((v) => Number.isFinite(v) && v >= 0, "Enter the total shipping + customs cost (0 if not known yet)."),
  tracking_no: z.string().trim().optional().default(""),
  shipment_date: optDate,
  expected_arrival_date: optDate,
  actual_arrival_date: optDate,
  status: z.enum(["draft", "in_transit", "arrived"]),
  notes: z.string().trim().optional().default(""),
  items: z
    .array(
      z.object({
        order_item_id: z.string().uuid(),
        quantity: z.union([z.string(), z.number()]).transform((v) => Number(v)).refine((v) => Number.isFinite(v) && v > 0, "Quantity must be more than 0."),
        unit_weight_kg: z.union([z.string(), z.number(), z.null()]).optional().transform((v) => (v === "" || v === null || v === undefined ? null : Number(v))).refine((v) => v === null || (Number.isFinite(v) && v > 0), "Weight must be more than 0."),
      }),
    )
    .min(1, "Pick at least one product for this shipment."),
});

async function affectedOrders(shipmentId: string): Promise<string[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("shipment_items").select("order_item:order_items(order_id)").eq("shipment_id", shipmentId);
  return [...new Set((data ?? []).map((r) => (r.order_item as unknown as { order_id: string } | null)?.order_id).filter(Boolean) as string[])];
}
async function syncAll(ids: string[]) {
  for (const id of ids) {
    await syncOrderStatus(id);
    revalidatePath(`/orders/${id}`);
  }
}

export async function saveShipment(id: string | null, _prev: ActionState, form: FormData): Promise<ActionState> {
  await requireMember();
  let raw: unknown;
  try {
    raw = JSON.parse(String(form.get("payload") ?? "{}"));
  } catch {
    return { error: "The form data was unreadable. Please try again." };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const fe: Record<string, string> = {};
    parsed.error.issues.forEach((i) => (fe[i.path.join(".")] ??= i.message));
    return { error: parsed.error.issues[0].message, fieldErrors: fe };
  }
  const before = id ? await affectedOrders(id) : [];
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_shipment", { p_shipment_id: id, p: parsed.data });
  if (error) return { error: dbError(error) };
  const sid = data as string;
  await syncAll([...new Set([...before, ...(await affectedOrders(sid))])]);
  revalidatePath("/logistics");
  redirect(`/logistics/${sid}`);
}

/** Split the cost with the tested finance engine; the database checks it adds up and locks it in. */
export async function finaliseShipment(id: string): Promise<{ error?: string }> {
  await requireMember();
  const supabase = await createClient();
  const [{ data: s }, { data: lines }] = await Promise.all([
    supabase.from("shipments").select("total_cost_inr, status").eq("id", id).single(),
    supabase.from("shipment_items").select("order_item_id, quantity, unit_weight_kg").eq("shipment_id", id),
  ]);
  if (!s) return { error: "Shipment not found." };
  if (Number(s.total_cost_inr) <= 0 && !(lines ?? []).length) return { error: "Nothing to finalise." };
  const r = allocateByWeight(s.total_cost_inr, (lines ?? []).map((l) => ({ id: l.order_item_id, quantity: l.quantity, unitWeightKg: l.unit_weight_kg })));
  if (!r.ok) {
    return { error: r.error === "MISSING_WEIGHT" ? "Every product needs a weight per unit before the cost can be finalised." : `Can't split the cost (${r.error}).` };
  }
  const allocs = r.lines.map((l) => ({ order_item_id: l.id, allocated_cost_inr: l.allocatedInr.toFixed(2) }));
  const { error } = await supabase.rpc("finalise_shipment", { p_shipment_id: id, p_allocs: allocs });
  if (error) return { error: dbError(error) };
  await syncAll(await affectedOrders(id));
  revalidatePath(`/logistics/${id}`);
  revalidatePath("/logistics");
  return {};
}

export async function reopenShipment(id: string): Promise<{ error?: string }> {
  await requireOwner();
  const supabase = await createClient();
  const { error } = await supabase.rpc("reopen_shipment", { p_shipment_id: id });
  if (error) return { error: dbError(error) };
  await syncAll(await affectedOrders(id));
  revalidatePath(`/logistics/${id}`);
  revalidatePath("/logistics");
  return {};
}

/** Mark every product in an arrived shipment as delivered to the client (adds the shipped quantity, capped at what was ordered). */
export async function markShipmentDelivered(id: string): Promise<{ error?: string }> {
  await requireMember();
  const supabase = await createClient();
  // Claim the shipment first so a double click can't add the quantities twice.
  const { data: claimed } = await supabase.from("shipments").update({ delivered_at: new Date().toISOString() }).eq("id", id).is("delivered_at", null).select("id");
  if (!claimed?.length) return { error: "This shipment was already marked as delivered." };
  const { data: lines } = await supabase.from("shipment_items").select("quantity, order_item:order_items(id, quantity, delivered_qty, order_id)").eq("shipment_id", id);
  for (const l of lines ?? []) {
    const oi = l.order_item as unknown as { id: string; quantity: string; delivered_qty: string } | null;
    if (!oi) continue;
    const next = Math.min(Number(oi.quantity), Number(oi.delivered_qty) + Number(l.quantity));
    const { error } = await supabase.from("order_items").update({ delivered_qty: next }).eq("id", oi.id);
    if (error) return { error: dbError(error) };
  }
  await syncAll(await affectedOrders(id));
  revalidatePath(`/logistics/${id}`);
  return {};
}
