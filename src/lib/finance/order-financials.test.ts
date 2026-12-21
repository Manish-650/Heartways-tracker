import { describe, expect, it } from "vitest";
import { businessProfit, computeOrderCosts, type OFItem, type OFPurchase, type OFShipment, type OFShipmentLine } from "./order-financials";

const s = (v: { toFixed: (n: number) => string } | null) => (v === null ? null : v.toFixed(2));

const A: OFItem = { id: "A", order_id: "O1", product_name: "Product A", quantity: 3, unit_price_inr: 10000, unit_weight_kg: 2 };
const B: OFItem = { id: "B", order_id: "O1", product_name: "Product B", quantity: 2, unit_price_inr: 15000, unit_weight_kg: 2 };
const pA: OFPurchase = { order_item_id: "A", quantity: 3, unit_price: 50, currency: "USD", exchange_rate: 90, amount_inr_actual: null, status: "received" };
const pB: OFPurchase = { order_item_id: "B", quantity: 2, unit_price: 100, currency: "INR", exchange_rate: 1, amount_inr_actual: null, status: "received" };
const line = (shipment_id: string, item: OFItem, qty: number, alloc: number | null = null, w: number | null = 2): OFShipmentLine =>
  ({ shipment_id, order_item_id: item.id, order_id: item.order_id, quantity: qty, unit_weight_kg: w, allocated_cost_inr: alloc });
const ship = (id: string, status: OFShipment["status"], cost: number): OFShipment => ({ id, shipment_no: id, status, total_cost_inr: cost });

describe("order costs: the spec order", () => {
  it("finalised shipment → Final ₹44,300", () => {
    const r = computeOrderCosts(["O1"], [A, B], [pA, pB], [ship("S1", "finalised", 2000)], [line("S1", A, 3, 1200), line("S1", B, 2, 800)], []).get("O1")!;
    expect(s(r.profit.grossProfit)).toBe("44300.00");
    expect(r.profit.basis).toBe("final");
    expect(r.warnings).toEqual([]);
  });
  it("draft shipment → same figures, Estimated (live split)", () => {
    const r = computeOrderCosts(["O1"], [A, B], [pA, pB], [ship("S1", "in_transit", 2000)], [line("S1", A, 3), line("S1", B, 2)], []).get("O1")!;
    expect(s(r.profit.logisticsInr)).toBe("2000.00");
    expect(s(r.profit.grossProfit)).toBe("44300.00");
    expect(r.profit.basis).toBe("estimated");
  });
});

describe("products that never ship through the logistics company", () => {
  it("no-shipping product + finalised shipment for the other → Final", () => {
    const Bn = { ...B, no_logistics: true };
    const r = computeOrderCosts(["O1"], [A, Bn], [pA, pB], [ship("S1", "finalised", 1500)], [line("S1", A, 3, 1500)], []).get("O1")!;
    expect(r.profit.basis).toBe("final");
    expect(s(r.profit.items.find((i) => i.id === "B")!.logisticsInr)).toBe("0.00");
    expect(s(r.profit.grossProfit)).toBe(String((60000 - 13700 - 1500).toFixed(2)));
  });
  it("without the flag, an unshipped product keeps the order Estimated", () => {
    const r = computeOrderCosts(["O1"], [A, B], [pA, pB], [ship("S1", "finalised", 1500)], [line("S1", A, 3, 1500)], []).get("O1")!;
    expect(r.profit.basis).toBe("estimated");
  });
  it("the flag is ignored once the product is actually in a shipment", () => {
    const Bn = { ...B, no_logistics: true };
    const r = computeOrderCosts(["O1"], [A, Bn], [pA, pB], [ship("S1", "in_transit", 2000)], [line("S1", A, 3), line("S1", Bn, 2)], []).get("O1")!;
    expect(s(r.profit.items.find((i) => i.id === "B")!.logisticsInr)).toBe("800.00");
    expect(r.profit.basis).toBe("estimated");
  });
});

describe("partial and multiple shipments", () => {
  it("6 of 10 units shipped in a finalised shipment → still Estimated, with a warning", () => {
    const X: OFItem = { id: "X", order_id: "O2", product_name: "X", quantity: 10, unit_price_inr: 1000, unit_weight_kg: 1 };
    const px: OFPurchase = { ...pB, order_item_id: "X", quantity: 10, unit_price: 500 };
    const r = computeOrderCosts(["O2"], [X], [px], [ship("S1", "finalised", 600)], [line("S1", X, 6, 600, 1)], []).get("O2")!;
    expect(r.profit.basis).toBe("estimated");
    expect(r.warnings[0]).toMatch(/only 6 of 10/);
  });
  it("same product across two finalised shipments → costs add up, Final", () => {
    const X: OFItem = { id: "X", order_id: "O2", product_name: "X", quantity: 10, unit_price_inr: 1000, unit_weight_kg: 1 };
    const px: OFPurchase = { ...pB, order_item_id: "X", quantity: 10, unit_price: 500 };
    const r = computeOrderCosts(["O2"], [X], [px], [ship("S1", "finalised", 600), ship("S2", "finalised", 450)], [line("S1", X, 6, 600, 1), line("S2", X, 4, 450, 1)], []).get("O2")!;
    expect(s(r.profit.logisticsInr)).toBe("1050.00");
    expect(r.profit.basis).toBe("final");
    expect(s(r.profit.grossProfit)).toBe("3950.00");
  });
  it("one shipment shared by two orders splits by weight across both", () => {
    const C: OFItem = { id: "C", order_id: "O3", product_name: "C", quantity: 1, unit_price_inr: 5000, unit_weight_kg: 5 };
    const pc: OFPurchase = { ...pB, order_item_id: "C", quantity: 1, unit_price: 1000 };
    const m = computeOrderCosts(["O1", "O3"], [A, B, C], [pA, pB, pc], [ship("S1", "in_transit", 3000)], [line("S1", A, 3), line("S1", B, 2), line("S1", C, 1, null, 5)], []);
    expect(s(m.get("O1")!.profit.logisticsInr)).toBe("2000.00");
    expect(s(m.get("O3")!.profit.logisticsInr)).toBe("1000.00");
  });
  it("missing weight: cost kept as a flagged placeholder, never lost, totals reconcile across orders", () => {
    const C: OFItem = { id: "C", order_id: "O3", product_name: "C", quantity: 1, unit_price_inr: 5000, unit_weight_kg: null };
    const m = computeOrderCosts(["O1", "O3"], [A, C], [pA], [ship("S1", "in_transit", 1000.01)], [line("S1", A, 3), line("S1", C, 1, null, null)], []);
    const o1 = m.get("O1")!, o3 = m.get("O3")!;
    expect(s(o1.unallocatedLogistics.plus(o3.unallocatedLogistics))).toBe("1000.01");
    expect(o1.warnings[0]).toMatch(/placeholder/);
    expect(o1.profit.basis).toBe("estimated");
  });
});

describe("overheads and business totals", () => {
  it("order overheads reduce net, not gross; cancelled ones are ignored", () => {
    const r = computeOrderCosts(["O1"], [A, B], [pA, pB], [ship("S1", "finalised", 2000)], [line("S1", A, 3, 1200), line("S1", B, 2, 800)], [
      { order_id: "O1", amount_inr: 500, cancelled: false },
      { order_id: "O1", amount_inr: 999, cancelled: true },
    ]).get("O1")!;
    expect(s(r.profit.grossProfit)).toBe("44300.00");
    expect(s(r.profit.netProfit)).toBe("43800.00");
  });
  it("business: actual and estimated kept apart; general overheads reduce net", () => {
    const fin = computeOrderCosts(["O1"], [A, B], [pA, pB], [ship("S1", "finalised", 2000)], [line("S1", A, 3, 1200), line("S1", B, 2, 800)], [{ order_id: "O1", amount_inr: 300, cancelled: false }]).get("O1")!;
    const est = computeOrderCosts(["O9"], [{ ...A, id: "Z", order_id: "O9" }], [], [], [], []).get("O9")!;
    const b = businessProfit([fin.profit, est.profit], [1000, 200]);
    expect(s(b.grossActual)).toBe("44300.00");
    expect(s(b.grossEstimated)).toBe("30000.00");
    expect(b.actualCount).toBe(1);
    expect(s(b.net)).toBe(String((44300 + 30000 - 300 - 1200).toFixed(2)));
  });
  it("a loss-making order is reported as a loss", () => {
    const cheap = { ...A, unit_price_inr: 4000 };
    const r = computeOrderCosts(["O1"], [cheap], [pA], [ship("S1", "finalised", 1500)], [line("S1", cheap, 3, 1500)], []).get("O1")!;
    expect(s(r.profit.grossProfit)).toBe("-3000.00");
    expect(s(r.profit.marginPct)).toBe("-25.00");
  });
});
