import { describe, expect, it } from "vitest";
import {
  allocateByWeight,
  amountInWords,
  convertPurchase,
  deriveOrderStatus,
  financialYear,
  financialYearRange,
  formatINR,
  formatInvoiceNumber,
  inrToUsd,
  invoiceTotals,
  itemProfit,
  orderProfit,
  paymentSummary,
  taxTypeFor,
  usdToInr,
  validateGstin,
  validateInvoiceNumber,
  validateRate,
  type ItemCostInput,
} from "./index";

const s = (v: { toFixed: (n: number) => string } | null) => (v === null ? null : v.toFixed(2));

/** The sample order from the build spec (section 20). */
function specOrder(): ItemCostInput[] {
  const alloc = allocateByWeight(2000, [
    { id: "A", quantity: 3, unitWeightKg: 2 },
    { id: "B", quantity: 2, unitWeightKg: 2 },
  ]);
  if (!alloc.ok) throw new Error("allocation failed");
  const logi = Object.fromEntries(alloc.lines.map((l) => [l.id, l.allocatedInr]));
  return [
    {
      id: "A", requiredQty: 3, unitSellingPrice: 10000, logisticsInr: logi.A, logisticsFinal: true,
      purchases: [{ quantity: 3, unitPrice: 50, currency: "USD", exchangeRate: 90 }],
    },
    {
      id: "B", requiredQty: 2, unitSellingPrice: 15000, logisticsInr: logi.B, logisticsFinal: true,
      purchases: [{ quantity: 2, unitPrice: 100, currency: "INR", exchangeRate: 1 }],
    },
  ];
}

describe("spec sample order (Example Client Pvt Ltd)", () => {
  it("allocates ₹2,000 logistics 60/40 by weight", () => {
    const r = allocateByWeight(2000, [
      { id: "A", quantity: 3, unitWeightKg: 2 },
      { id: "B", quantity: 2, unitWeightKg: 2 },
    ]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.totalWeightKg.toString()).toBe("10");
    expect(s(r.lines[0].allocatedInr)).toBe("1200.00");
    expect(s(r.lines[1].allocatedInr)).toBe("800.00");
    expect(s(r.lines[0].perUnitInr)).toBe("400.00");
  });

  it("product A matches expected figures", () => {
    const a = itemProfit(specOrder()[0]);
    expect(s(a.purchaseCostInr)).toBe("13500.00");
    expect(s(a.logisticsInr)).toBe("1200.00");
    expect(s(a.landedCost)).toBe("14700.00");
    expect(s(a.sellingValue)).toBe("30000.00");
    expect(s(a.grossProfit)).toBe("15300.00");
    expect(s(a.landedCostPerUnit)).toBe("4900.00");
    expect(s(a.profitPerUnit)).toBe("5100.00");
    expect(s(a.marginPct)).toBe("51.00");
    expect(s(a.markupPct)).toBe("104.08");
    expect(a.basis).toBe("final");
  });

  it("product B matches expected figures", () => {
    const b = itemProfit(specOrder()[1]);
    expect(s(b.purchaseCostInr)).toBe("200.00");
    expect(s(b.logisticsInr)).toBe("800.00");
    expect(s(b.landedCost)).toBe("1000.00");
    expect(s(b.sellingValue)).toBe("30000.00");
    expect(s(b.grossProfit)).toBe("29000.00");
  });

  it("order totals match expected figures, GST excluded from profit", () => {
    const o = orderProfit(specOrder());
    expect(s(o.purchaseCostInr)).toBe("13700.00");
    expect(s(o.logisticsInr)).toBe("2000.00");
    expect(s(o.landedCost)).toBe("15700.00");
    expect(s(o.sellingValue)).toBe("60000.00");
    expect(s(o.grossProfit)).toBe("44300.00");
    expect(s(o.marginPct)).toBe("73.83");
    expect(o.basis).toBe("final");

    const inv = invoiceTotals(
      [
        { quantity: 3, rate: 10000, gstRate: 18 },
        { quantity: 2, rate: 15000, gstRate: 18 },
      ],
      "inter_state",
    );
    expect(s(inv.taxable)).toBe("60000.00");
    expect(s(inv.tax)).toBe("10800.00");
    expect(s(inv.total)).toBe("70800.00");
    // Profit is unchanged by GST
    expect(s(o.grossProfit)).toBe("44300.00");
  });
});

describe("real invoice 2026-27/M/18", () => {
  it("reproduces IGST 18% for Punjab -> Maharashtra", () => {
    expect(taxTypeFor("03", "27")).toBe("inter_state");
    const inv = invoiceTotals([{ quantity: 8, rate: 9700, discount: 0, gstRate: 18 }], "inter_state");
    expect(s(inv.amount)).toBe("77600.00");
    expect(s(inv.taxable)).toBe("77600.00");
    expect(s(inv.igst)).toBe("13968.00");
    expect(s(inv.cgst)).toBe("0.00");
    expect(s(inv.total)).toBe("91568.00");
    expect(amountInWords(inv.total)).toBe("Indian Rupees Ninety One Thousand Five Hundred Sixty Eight Only");
  });
  it("formats the invoice number like the original", () => {
    expect(financialYear("2026-12-06")).toBe("2026-27");
    expect(formatInvoiceNumber("2026-27", "M", 18)).toBe("2026-27/M/18");
    expect(validateInvoiceNumber("2026-27/M/18")).toBeNull();
    expect(validateInvoiceNumber("2026-27/MSERIES/1234")).not.toBeNull();
  });
  it("validates GSTINs on the invoice", () => {
    expect(validateGstin("03AAAFH1234B1Z7")).toBeNull();
    expect(validateGstin("27AAACE1234F1Z5")).toBeNull();
    expect(validateGstin("99AAACE1234F1Z5")).not.toBeNull();
    expect(validateGstin("27AAACE1234")).not.toBeNull();
  });
});

describe("GST treatment", () => {
  it("splits CGST/SGST for same-state supply", () => {
    expect(taxTypeFor("03", "03")).toBe("intra_state");
    const inv = invoiceTotals([{ quantity: 1, rate: 1000.55, gstRate: 18 }], "intra_state");
    expect(s(inv.cgst)).toBe("90.05");
    expect(s(inv.sgst)).toBe("90.05");
    expect(s(inv.igst)).toBe("0.00");
    expect(s(inv.total)).toBe("1180.65");
  });
  it("returns null tax type when state is unknown (user must choose)", () => {
    expect(taxTypeFor("03", null)).toBeNull();
  });
  it("applies no tax when treatment is none", () => {
    const inv = invoiceTotals([{ quantity: 2, rate: 500, gstRate: 18 }], "none");
    expect(s(inv.tax)).toBe("0.00");
    expect(s(inv.total)).toBe("1000.00");
  });
  it("supports configurable rate and per-line rates", () => {
    const inv = invoiceTotals(
      [
        { quantity: 1, rate: 1000, gstRate: 12 },
        { quantity: 1, rate: 1000, gstRate: 28 },
      ],
      "inter_state",
    );
    expect(s(inv.igst)).toBe("400.00");
  });
  it("taxes freight by default and can add it untaxed", () => {
    const taxed = invoiceTotals([{ quantity: 1, rate: 1000, gstRate: 18 }], "inter_state", { freight: 100 });
    expect(s(taxed.total)).toBe("1298.00");
    const untaxed = invoiceTotals([{ quantity: 1, rate: 1000, gstRate: 18 }], "inter_state", { freight: 100, freightTaxable: false });
    expect(s(untaxed.total)).toBe("1280.00");
  });
  it("applies line discounts before tax", () => {
    const inv = invoiceTotals([{ quantity: 2, rate: 1000, discount: 200, gstRate: 18 }], "inter_state");
    expect(s(inv.taxable)).toBe("1800.00");
    expect(s(inv.igst)).toBe("324.00");
  });
});

describe("currency", () => {
  it("converts USD purchases with the locked rate", () => {
    const c = convertPurchase({ quantity: 3, unitPrice: 50, currency: "USD", exchangeRate: 90 });
    expect(s(c.costInr)).toBe("13500.00");
    expect(s(c.unitCostInr)).toBe("4500.00");
  });
  it("keeps INR purchases at rate 1 regardless of the input", () => {
    const c = convertPurchase({ quantity: 2, unitPrice: 100, currency: "INR", exchangeRate: 85 });
    expect(s(c.costInr)).toBe("200.00");
    expect(validateRate("INR", 85)).not.toBeNull();
    expect(validateRate("USD", 0)).not.toBeNull();
    expect(validateRate("USD", 88.5)).toBeNull();
  });
  it("prefers the actual INR debited when given (card forex markup)", () => {
    const c = convertPurchase({ quantity: 1, unitPrice: 100, currency: "USD", exchangeRate: 90, actualInr: 9315.4 });
    expect(s(c.computedInr)).toBe("9000.00");
    expect(s(c.costInr)).toBe("9315.40");
    expect(c.usesActualInr).toBe(true);
  });
  it("historical purchases do not change when today's rate changes", () => {
    const old = { quantity: 1, unitPrice: 100, currency: "USD" as const, exchangeRate: 83.25 };
    const before = convertPurchase(old).costInr.toFixed(2);
    // A new purchase at a new rate does not touch the old snapshot.
    convertPurchase({ ...old, exchangeRate: 91 });
    expect(convertPurchase(old).costInr.toFixed(2)).toBe(before);
    expect(before).toBe("8325.00");
  });
  it("converts both directions", () => {
    expect(s(usdToInr(12.34, 90))).toBe("1110.60");
    expect(s(inrToUsd(1110.6, 90))).toBe("12.34");
    expect(inrToUsd(100, 0)).toBeNull();
  });
});

describe("procurement batches", () => {
  it("adds multiple batches with different suppliers, currencies and rates", () => {
    const p = itemProfit({
      id: "X", requiredQty: 10, unitSellingPrice: 2000, logisticsInr: 500, logisticsFinal: true,
      purchases: [
        { quantity: 6, unitPrice: 10, currency: "USD", exchangeRate: 88 }, // 5280
        { quantity: 4, unitPrice: 1000, currency: "INR", exchangeRate: 1 }, // 4000
      ],
    });
    expect(s(p.purchaseCostInr)).toBe("9280.00");
    expect(s(p.landedCost)).toBe("9780.00");
    expect(s(p.grossProfit)).toBe("10220.00");
    expect(p.basis).toBe("final");
  });
  it("labels partial procurement as estimated", () => {
    const p = itemProfit({
      id: "X", requiredQty: 10, unitSellingPrice: 2000, logisticsInr: 0, logisticsFinal: false,
      purchases: [{ quantity: 6, unitPrice: 10, currency: "USD", exchangeRate: 88 }],
    });
    expect(p.fullyProcured).toBe(false);
    expect(p.basis).toBe("estimated");
    expect(p.warnings.length).toBeGreaterThan(0);
  });
  it("ignores cancelled purchase entries", () => {
    const p = itemProfit({
      id: "X", requiredQty: 1, unitSellingPrice: 100, logisticsInr: 0, logisticsFinal: true,
      purchases: [
        { quantity: 1, unitPrice: 50, currency: "INR", exchangeRate: 1, status: "cancelled" },
        { quantity: 1, unitPrice: 60, currency: "INR", exchangeRate: 1 },
      ],
    });
    expect(s(p.purchaseCostInr)).toBe("60.00");
  });
});

describe("weight allocation edge cases", () => {
  it("refuses to allocate when any weight is missing", () => {
    const r = allocateByWeight(1000, [
      { id: "A", quantity: 1, unitWeightKg: 2 },
      { id: "B", quantity: 1, unitWeightKg: null },
      { id: "C", quantity: 1, unitWeightKg: 0 },
    ]);
    expect(r.ok).toBe(false);
    if (!r.ok && r.error === "MISSING_WEIGHT") expect(r.missingIds).toEqual(["B", "C"]);
  });
  it("puts rounding remainder on the last line so totals reconcile", () => {
    const r = allocateByWeight(1000, [
      { id: "A", quantity: 1, unitWeightKg: 1 },
      { id: "B", quantity: 1, unitWeightKg: 1 },
      { id: "C", quantity: 1, unitWeightKg: 1 },
    ]);
    if (!r.ok) throw new Error();
    expect(r.lines.map((l) => l.allocatedInr.toFixed(2))).toEqual(["333.33", "333.33", "333.34"]);
    const total = r.lines.reduce((a, l) => a.plus(l.allocatedInr), r.lines[0].allocatedInr.minus(r.lines[0].allocatedInr));
    expect(total.toFixed(2)).toBe("1000.00");
  });
  it("reconciles exactly over many awkward weights", () => {
    const items = Array.from({ length: 7 }, (_, i) => ({ id: String(i), quantity: i + 1, unitWeightKg: 0.37 * (i + 1) }));
    const r = allocateByWeight(9876.53, items);
    if (!r.ok) throw new Error();
    const total = r.lines.reduce((a, l) => a + Math.round(l.allocatedInr.toNumber() * 100), 0);
    expect(total).toBe(987653);
  });
  it("rejects negative cost and empty shipments", () => {
    expect(allocateByWeight(-1, [{ id: "A", quantity: 1, unitWeightKg: 1 }]).ok).toBe(false);
    expect(allocateByWeight(100, []).ok).toBe(false);
  });
});

describe("profit edge cases", () => {
  it("handles negative profit (a loss)", () => {
    const p = itemProfit({
      id: "L", requiredQty: 2, unitSellingPrice: 1000, logisticsInr: 300, logisticsFinal: true,
      purchases: [{ quantity: 2, unitPrice: 12, currency: "USD", exchangeRate: 90 }], // 2160
    });
    expect(s(p.grossProfit)).toBe("-460.00");
    expect(s(p.marginPct)).toBe("-23.00");
    expect(p.grossProfit.isNegative()).toBe(true);
  });
  it("never shows a margin when selling value is zero", () => {
    const p = itemProfit({
      id: "Z", requiredQty: 1, unitSellingPrice: 0, logisticsInr: 0, logisticsFinal: true,
      purchases: [{ quantity: 1, unitPrice: 10, currency: "INR", exchangeRate: 1 }],
    });
    expect(p.marginPct).toBeNull();
  });
  it("separates gross and net profit when overheads exist", () => {
    const o = orderProfit(specOrder(), [300, 200]);
    expect(s(o.grossProfit)).toBe("44300.00");
    expect(s(o.netProfit)).toBe("43800.00");
  });
  it("counts unallocated logistics and marks the order estimated", () => {
    const o = orderProfit(specOrder(), [], 500);
    expect(s(o.logisticsInr)).toBe("2500.00");
    expect(o.basis).toBe("estimated");
  });
});

describe("payments", () => {
  it("unpaid, partial, full and overdue", () => {
    expect(paymentSummary(70800, [], "2027-01-31", "2027-01-01").status).toBe("unpaid");
    const part = paymentSummary(70800, [{ amount: 30000 }], "2027-01-31", "2027-01-01");
    expect(part.status).toBe("partially_paid");
    expect(s(part.balance)).toBe("40800.00");
    expect(paymentSummary(70800, [{ amount: 30000 }, { amount: 40800 }], null, "2027-01-01").status).toBe("fully_paid");
    expect(paymentSummary(70800, [{ amount: 30000 }], "2027-01-31", "2027-02-01").status).toBe("overdue");
  });
  it("reversal entries reduce the amount received", () => {
    const r = paymentSummary(1000, [{ amount: 1000 }, { amount: -1000 }, { amount: 600 }], null, "2027-01-01");
    expect(r.status).toBe("partially_paid");
    expect(s(r.balance)).toBe("400.00");
  });
});

describe("order status workflow", () => {
  const items = [{ requiredQty: 3, purchasedQty: 3, deliveredQty: 3 }];
  it("does not complete when paid but not delivered", () => {
    const st = deriveOrderStatus({
      quotationConfirmed: true,
      items: [{ requiredQty: 3, purchasedQty: 3, deliveredQty: 1 }],
      anyShipmentInTransit: false,
      invoices: [{ status: "sent", total: 100, received: 100 }],
      cancelled: false,
    });
    expect(st).not.toBe("completed");
  });
  it("does not complete on partial payment", () => {
    expect(deriveOrderStatus({ quotationConfirmed: true, items, anyShipmentInTransit: false, invoices: [{ status: "sent", total: 100, received: 50 }], cancelled: false })).toBe("partially_paid");
  });
  it("completes when delivered, invoice sent and fully paid", () => {
    expect(deriveOrderStatus({ quotationConfirmed: true, items, anyShipmentInTransit: false, invoices: [{ status: "sent", total: 100, received: 100 }], cancelled: false })).toBe("completed");
  });
  it("walks through procurement stages", () => {
    const base = { quotationConfirmed: true, anyShipmentInTransit: false, invoices: [], cancelled: false };
    expect(deriveOrderStatus({ ...base, quotationConfirmed: false, items: [{ requiredQty: 10, purchasedQty: 0, deliveredQty: 0 }] })).toBe("order_received");
    expect(deriveOrderStatus({ ...base, items: [{ requiredQty: 10, purchasedQty: 0, deliveredQty: 0 }] })).toBe("procurement_pending");
    expect(deriveOrderStatus({ ...base, items: [{ requiredQty: 10, purchasedQty: 6, deliveredQty: 0 }] })).toBe("partially_purchased");
    expect(deriveOrderStatus({ ...base, items: [{ requiredQty: 10, purchasedQty: 10, deliveredQty: 0 }] })).toBe("fully_purchased");
    expect(deriveOrderStatus({ ...base, anyShipmentInTransit: true, items: [{ requiredQty: 10, purchasedQty: 10, deliveredQty: 0 }] })).toBe("in_transit");
  });
  it("ignores cancelled invoices", () => {
    expect(deriveOrderStatus({ quotationConfirmed: true, items, anyShipmentInTransit: false, invoices: [{ status: "cancelled", total: 100, received: 0 }], cancelled: false })).toBe("delivered");
  });
});

describe("formatting and dates", () => {
  it("uses Indian digit grouping", () => {
    expect(formatINR(1234567.891)).toBe("₹12,34,567.89");
  });
  it("financial year boundaries", () => {
    expect(financialYear("2027-03-31")).toBe("2026-27");
    expect(financialYear("2027-04-01")).toBe("2027-28");
    expect(financialYearRange("2026-12-06")).toEqual({ from: "2026-04-01", to: "2027-03-31" });
  });
  it("amount in words handles lakhs, crores and paise", () => {
    expect(amountInWords(70800)).toBe("Indian Rupees Seventy Thousand Eight Hundred Only");
    expect(amountInWords(12345678.5)).toBe("Indian Rupees One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight and Fifty Paise Only");
  });
});

describe("advances and proformas (as on invoices 2025-26/M/01 and /02)", () => {
  it("an advance printed on the tax invoice reduces what's payable", () => {
    const r = paymentSummary(769950, [], null, "2026-04-01", 65250);
    expect(s(r.payable)).toBe("704700.00");
    expect(r.status).toBe("partially_paid");
    const paid = paymentSummary(769950, [{ amount: 704700 }], null, "2026-04-01", 65250);
    expect(paid.status).toBe("fully_paid");
    expect(s(paid.balance)).toBe("0.00");
  });
  it("a proforma never counts as an invoice for the order's status", () => {
    const items = [{ requiredQty: 2, purchasedQty: 2, deliveredQty: 2 }];
    const base = { quotationConfirmed: true, items, anyShipmentInTransit: false, cancelled: false };
    expect(deriveOrderStatus({ ...base, invoices: [{ status: "sent", kind: "proforma", total: 100, received: 10 }] })).toBe("delivered");
    expect(deriveOrderStatus({
      ...base,
      invoices: [
        { status: "sent", kind: "proforma", total: 100, received: 10 },
        { status: "sent", kind: "tax_invoice", total: 100, received: 100 },
      ],
    })).toBe("completed");
  });
});
