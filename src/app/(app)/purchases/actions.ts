"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { validateRate } from "@/lib/finance/currency";
import { dbError, fieldErrors, formObject, type ActionState } from "@/lib/forms";
import { lookupProduct, type ProductLookup } from "@/lib/product-lookup";
import { createClient } from "@/lib/supabase/server";
import { syncOrderStatus } from "../orders/actions";

const MARKETS = ["amazon_com", "amazon_in", "alibaba", "aliexpress", "ebay", "other"] as const;
const posNum = (msg: string) => z.string().trim().min(1, msg).refine((v) => Number.isFinite(Number(v)) && Number(v) > 0, msg);
const optDate = z.string().trim().optional().transform((v) => (v ? v : null));

const schema = z
  .object({
    order_item_id: z.string().uuid(),
    supplier_id: z.string().optional().transform((v) => (v ? v : null)),
    new_supplier_name: z.string().trim().optional().default(""),
    marketplace: z.enum(MARKETS),
    purchase_url: z.string().trim().optional().default("").refine((v) => !v || /^https?:\/\//i.test(v), "Link must start with http:// or https://"),
    purchase_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the purchase date."),
    quantity: posNum("Enter how many units you bought."),
    unit_price: z.string().trim().min(1, "Enter the price per unit.").refine((v) => Number.isFinite(Number(v)) && Number(v) >= 0, "Enter a valid price."),
    currency: z.enum(["INR", "USD"]),
    exchange_rate: z.string().trim().optional().default("1"),
    rate_source: z.string().trim().optional().default("manual"),
    rate_date: optDate,
    amount_inr_actual: z.string().trim().optional().transform((v) => (v ? v : null)).refine((v) => v === null || (Number.isFinite(Number(v)) && Number(v) >= 0), "Enter a valid amount."),
    expected_delivery_date: optDate,
    received_date: optDate,
    status: z.enum(["ordered", "received", "cancelled"]),
    notes: z.string().trim().optional().default(""),
  })
  .superRefine((v, ctx) => {
    if (!v.supplier_id && !v.new_supplier_name) ctx.addIssue({ code: "custom", path: ["supplier_id"], message: "Choose a supplier or type a new one." });
    const rate = v.currency === "INR" ? "1" : v.exchange_rate;
    const err = validateRate(v.currency, rate);
    if (err) ctx.addIssue({ code: "custom", path: ["exchange_rate"], message: err });
  });

export async function savePurchase(id: string | null, _prev: ActionState, form: FormData): Promise<ActionState> {
  await requireMember();
  const parsed = schema.safeParse(formObject(form));
  if (!parsed.success) return { error: "Please fix the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };
  const v = parsed.data;
  const supabase = await createClient();

  // Find or create the supplier so supplier-wise spending stays accurate.
  let supplierId = v.supplier_id;
  let supplierName = "";
  if (!supplierId) {
    const { data: existing } = await supabase.from("suppliers").select("id, name").ilike("name", v.new_supplier_name.replace(/[%_\\]/g, (c) => `\\${c}`)).eq("marketplace", v.marketplace).maybeSingle();
    if (existing) {
      supplierId = existing.id;
      supplierName = existing.name;
    } else {
      const { data: created, error } = await supabase.from("suppliers").insert({ name: v.new_supplier_name, marketplace: v.marketplace }).select("id, name").single();
      if (error) return { error: dbError(error) };
      supplierId = created.id;
      supplierName = created.name;
    }
  } else {
    const { data: s } = await supabase.from("suppliers").select("name").eq("id", supplierId).single();
    supplierName = s?.name ?? "";
  }

  const row = {
    order_item_id: v.order_item_id,
    supplier_id: supplierId,
    supplier_name: supplierName,
    marketplace: v.marketplace,
    purchase_url: v.purchase_url,
    purchase_date: v.purchase_date,
    quantity: v.quantity,
    unit_price: v.unit_price,
    currency: v.currency,
    exchange_rate: v.currency === "INR" ? "1" : v.exchange_rate,
    rate_source: v.currency === "INR" ? "fixed" : v.rate_source || "manual",
    rate_date: v.currency === "INR" ? null : v.rate_date ?? v.purchase_date,
    amount_inr_actual: v.amount_inr_actual,
    expected_delivery_date: v.expected_delivery_date,
    received_date: v.status === "received" ? v.received_date ?? v.purchase_date : v.received_date,
    status: v.status,
    notes: v.notes,
  };
  const q = id ? supabase.from("purchases").update(row).eq("id", id) : supabase.from("purchases").insert(row);
  const { error } = await q;
  if (error) return { error: dbError(error) };

  const { data: item } = await supabase.from("order_items").select("order_id").eq("id", v.order_item_id).single();
  if (item) {
    await syncOrderStatus(item.order_id);
    revalidatePath(`/orders/${item.order_id}`);
  }
  revalidatePath("/purchases");
  redirect(item ? `/orders/${item.order_id}#item-${v.order_item_id}` : "/purchases");
}

/** Purchases are never deleted: cancelling keeps the record but removes it from costs. */
export async function cancelPurchase(id: string) {
  await requireMember();
  const supabase = await createClient();
  const { data } = await supabase.from("purchases").update({ status: "cancelled" }).eq("id", id).select("order_item:order_items(order_id)").single();
  const orderId = (data?.order_item as unknown as { order_id: string } | null)?.order_id;
  if (orderId) {
    await syncOrderStatus(orderId);
    revalidatePath(`/orders/${orderId}`);
  }
  revalidatePath("/purchases");
}

export async function setDelivered(itemId: string, qty: string) {
  await requireMember();
  const n = Number(qty);
  if (!Number.isFinite(n) || n < 0) return { error: "Enter a valid quantity." };
  const supabase = await createClient();
  const { data: item } = await supabase.from("order_items").select("order_id, quantity").eq("id", itemId).single();
  if (!item) return { error: "Product not found." };
  if (n > Number(item.quantity)) return { error: `The client ordered ${Number(item.quantity)}; delivered can't be more.` };
  const { error } = await supabase.from("order_items").update({ delivered_qty: n }).eq("id", itemId);
  if (error) return { error: dbError(error) };
  await syncOrderStatus(item.order_id);
  revalidatePath(`/orders/${item.order_id}`);
  return {};
}

export async function lookupProductAction(url: string): Promise<ProductLookup> {
  await requireMember();
  return lookupProduct(url);
}
