import type { SupabaseClient } from "@supabase/supabase-js";
import { convertPurchase } from "@/lib/finance/currency";
import { d, Dec, r2, safeDiv, sum } from "@/lib/finance/money";
import type { Order, OrderItem, Purchase } from "@/lib/types";
import { loadOrderFinancials } from "./financials";

export interface ProductRow {
  id: string;
  name: string;
  url: string;
  hsn_code: string;
  uom: string;
  unit_weight_kg: string | null;
  notes: string;
  archived_at: string | null;
  created_at: string;
}

export interface ProductSummary extends ProductRow {
  orders: number;
  qtySold: Dec;
  salesValue: Dec;
  lastSoldOn: string | null;
  lastPrice: Dec | null;
  lastPurchaseUnitInr: Dec | null;
  lastSupplier: string | null;
}

type ItemWithOrder = Pick<OrderItem, "id" | "product_id" | "quantity" | "unit_price_inr"> & { order: { order_date: string; status: string } | null };
type PurchaseLite = Pick<Purchase, "purchase_date" | "quantity" | "unit_price" | "currency" | "exchange_rate" | "amount_inr_actual" | "supplier_name" | "status"> & { order_item_id: string };

/** Catalogue with what each product has sold for and last cost. Cancelled orders and purchases are ignored. */
export async function loadProductSummaries(supabase: SupabaseClient): Promise<ProductSummary[]> {
  const [p, i, pu] = await Promise.all([
    supabase.from("products").select("id, name, url, hsn_code, uom, unit_weight_kg, notes, archived_at, created_at").order("name"),
    supabase.from("order_items").select("id, product_id, quantity, unit_price_inr, order:orders(order_date, status)").not("product_id", "is", null),
    supabase.from("purchases").select("order_item_id, purchase_date, quantity, unit_price, currency, exchange_rate, amount_inr_actual, supplier_name, status").neq("status", "cancelled"),
  ]);
  for (const r of [p, i, pu]) if (r.error) throw new Error(r.error.message);
  const items = ((i.data ?? []) as unknown as ItemWithOrder[]).filter((x) => x.order && x.order.status !== "cancelled");
  const itemProduct = new Map(items.map((x) => [x.id, x.product_id!]));
  const purchases = (pu.data ?? []) as PurchaseLite[];

  return ((p.data ?? []) as ProductRow[]).map((prod) => {
    const mine = items.filter((x) => x.product_id === prod.id).sort((a, b) => b.order!.order_date.localeCompare(a.order!.order_date));
    const bought = purchases.filter((x) => itemProduct.get(x.order_item_id) === prod.id).sort((a, b) => b.purchase_date.localeCompare(a.purchase_date));
    const last = bought[0];
    const lastUnit = last
      ? safeDiv(convertPurchase({ quantity: last.quantity, unitPrice: last.unit_price, currency: last.currency, exchangeRate: last.exchange_rate, actualInr: last.amount_inr_actual }).costInr, last.quantity)
      : null;
    return {
      ...prod,
      orders: mine.length,
      qtySold: sum(mine.map((x) => x.quantity)),
      salesValue: sum(mine.map((x) => d(x.quantity).times(d(x.unit_price_inr)))),
      lastSoldOn: mine[0]?.order?.order_date ?? null,
      lastPrice: mine[0] ? d(mine[0].unit_price_inr) : null,
      lastPurchaseUnitInr: lastUnit ? r2(lastUnit) : null,
      lastSupplier: last?.supplier_name || null,
    };
  });
}

export interface ProductSale {
  orderId: string;
  orderNo: string;
  orderDate: string;
  client: string;
  status: string;
  quantity: Dec;
  unitPrice: Dec;
  landedPerUnit: Dec | null;
  profitPerUnit: Dec | null;
  marginPct: Dec | null;
  basis: "estimated" | "final" | "not_entered";
}

export interface ProductPurchase {
  orderId: string | null;
  orderNo: string;
  date: string;
  supplier: string;
  supplierId: string | null;
  marketplace: string;
  quantity: Dec;
  unitPrice: Dec;
  currency: string;
  exchangeRate: Dec;
  unitInr: Dec | null;
  status: string;
}

export async function loadProductHistory(supabase: SupabaseClient, productId: string) {
  const { data: product } = await supabase.from("products").select("*").eq("id", productId).maybeSingle();
  if (!product) return null;
  const { data: itemRows, error } = await supabase.from("order_items").select("id, order_id").eq("product_id", productId);
  if (error) throw new Error(error.message);
  const orderIds = [...new Set((itemRows ?? []).map((r) => r.order_id as string))];
  const itemIds = new Set((itemRows ?? []).map((r) => r.id as string));

  const { data: orderData } = orderIds.length
    ? await supabase.from("orders").select("*, client:clients(company_name)").in("id", orderIds).neq("status", "cancelled").order("order_date", { ascending: false })
    : { data: [] };
  const orders = (orderData ?? []) as (Order & { client: { company_name: string } | null })[];
  const fin = await loadOrderFinancials(supabase, orders);

  const sales: ProductSale[] = [];
  const buys: ProductPurchase[] = [];
  for (const f of fin) {
    const o = orders.find((x) => x.id === f.order.id)!;
    for (const it of f.items.filter((x) => itemIds.has(x.id))) {
      const ip = f.profit.items.find((x) => x.id === it.id);
      sales.push({
        orderId: o.id,
        orderNo: o.order_no,
        orderDate: o.order_date,
        client: o.client?.company_name ?? "",
        status: o.status,
        quantity: d(it.quantity),
        unitPrice: d(it.unit_price_inr),
        landedPerUnit: f.costsExcluded ? null : ip?.landedCostPerUnit ?? null,
        profitPerUnit: f.costsExcluded ? null : ip?.profitPerUnit ?? null,
        marginPct: f.costsExcluded ? null : ip?.marginPct ?? null,
        basis: f.costsExcluded ? "not_entered" : ip?.basis ?? "estimated",
      });
    }
    for (const pu of f.purchases.filter((x) => itemIds.has(x.order_item_id) && x.status !== "cancelled")) {
      const cost = convertPurchase({ quantity: pu.quantity, unitPrice: pu.unit_price, currency: pu.currency, exchangeRate: pu.exchange_rate, actualInr: pu.amount_inr_actual }).costInr;
      const unit = safeDiv(cost, pu.quantity);
      buys.push({
        orderId: o.id,
        orderNo: o.order_no,
        date: pu.purchase_date,
        supplier: pu.supplier_name,
        supplierId: pu.supplier_id,
        marketplace: pu.marketplace,
        quantity: d(pu.quantity),
        unitPrice: d(pu.unit_price),
        currency: pu.currency,
        exchangeRate: d(pu.exchange_rate),
        unitInr: unit ? r2(unit) : null,
        status: pu.status,
      });
    }
  }
  buys.sort((a, b) => b.date.localeCompare(a.date));

  const qtySold = sum(sales.map((s) => s.quantity));
  const salesValue = sum(sales.map((s) => s.quantity.times(s.unitPrice)));
  const prices = sales.map((s) => s.unitPrice);
  const unitCosts = buys.map((b) => b.unitInr).filter((x): x is Dec => !!x);
  return {
    product: product as ProductRow & { image_url: string; description: string },
    sales,
    purchases: buys,
    stats: {
      orders: new Set(sales.map((s) => s.orderId)).size,
      qtySold,
      salesValue,
      avgPrice: safeDiv(salesValue, qtySold),
      minPrice: prices.length ? Dec.min(...prices) : null,
      maxPrice: prices.length ? Dec.max(...prices) : null,
      avgUnitCost: unitCosts.length ? safeDiv(sum(buys.map((b) => (b.unitInr ? b.unitInr.times(b.quantity) : 0))), sum(buys.filter((b) => b.unitInr).map((b) => b.quantity))) : null,
      suppliers: [...new Set(buys.map((b) => b.supplier).filter(Boolean))],
    },
  };
}
