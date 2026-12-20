import Decimal from "decimal.js";
import { d, r2, sum, type Num } from "./money";

/**
 * inter_state: IGST (e.g. Punjab 03 -> Maharashtra 27, like invoice 2026-27/M/18)
 * intra_state: CGST + SGST, each half of the rate
 * none: no GST charged (exempt / nil-rated / export etc.: chosen by the user per invoice)
 */
export type TaxType = "inter_state" | "intra_state" | "none";

export function taxTypeFor(supplierStateCode: string | null | undefined, placeOfSupplyStateCode: string | null | undefined): TaxType | null {
  const a = (supplierStateCode ?? "").trim().padStart(2, "0");
  const b = (placeOfSupplyStateCode ?? "").trim().padStart(2, "0");
  if (!supplierStateCode || !placeOfSupplyStateCode) return null; // unknown: user must choose
  return a === b ? "intra_state" : "inter_state";
}

export interface InvoiceLineInput {
  quantity: Num;
  rate: Num; // unit price ex-GST
  discount?: Num; // absolute INR discount on the line
  gstRate: Num; // percent, e.g. 18
}

export interface InvoiceLineTotals {
  amount: Decimal;
  discount: Decimal;
  taxable: Decimal;
  gstRate: Decimal;
  cgst: Decimal;
  sgst: Decimal;
  igst: Decimal;
  tax: Decimal;
  total: Decimal;
}

export function lineTotals(line: InvoiceLineInput, taxType: TaxType): InvoiceLineTotals {
  const amount = r2(d(line.quantity).times(d(line.rate)));
  const discount = r2(line.discount);
  const taxable = amount.minus(discount);
  const rate = taxType === "none" ? d(0) : d(line.gstRate);
  let cgst = d(0), sgst = d(0), igst = d(0);
  if (taxType === "inter_state") {
    igst = r2(taxable.times(rate).div(100));
  } else if (taxType === "intra_state") {
    // Each half rounded separately, as printed on the invoice.
    cgst = r2(taxable.times(rate).div(200));
    sgst = r2(taxable.times(rate).div(200));
  }
  const tax = cgst.plus(sgst).plus(igst);
  return { amount, discount, taxable, gstRate: rate, cgst, sgst, igst, tax, total: taxable.plus(tax) };
}

export interface InvoiceTotals {
  lines: InvoiceLineTotals[];
  amount: Decimal;
  discount: Decimal;
  taxable: Decimal;
  cgst: Decimal;
  sgst: Decimal;
  igst: Decimal;
  tax: Decimal;
  freight: Decimal;
  freightTax: Decimal;
  total: Decimal;
}

/**
 * Freight ("Carriage & Freight") charged to the customer is, by default, added to the taxable value and
 * taxed at `freightGstRate` (GST value includes incidental charges). Set freightTaxable=false to add it untaxed.
 */
export function invoiceTotals(
  lines: InvoiceLineInput[],
  taxType: TaxType,
  opts: { freight?: Num; freightTaxable?: boolean; freightGstRate?: Num } = {},
): InvoiceTotals {
  const rows = lines.map((l) => lineTotals(l, taxType));
  const freight = r2(opts.freight);
  let freightTax = d(0);
  let fc = d(0), fs = d(0), fi = d(0);
  if (freight.gt(0) && opts.freightTaxable !== false) {
    const ft = lineTotals({ quantity: 1, rate: freight, gstRate: opts.freightGstRate ?? 18 }, taxType);
    fc = ft.cgst; fs = ft.sgst; fi = ft.igst; freightTax = ft.tax;
  }
  const taxable = sum(rows.map((r) => r.taxable));
  const cgst = sum(rows.map((r) => r.cgst)).plus(fc);
  const sgst = sum(rows.map((r) => r.sgst)).plus(fs);
  const igst = sum(rows.map((r) => r.igst)).plus(fi);
  const tax = cgst.plus(sgst).plus(igst);
  return {
    lines: rows,
    amount: sum(rows.map((r) => r.amount)),
    discount: sum(rows.map((r) => r.discount)),
    taxable,
    cgst,
    sgst,
    igst,
    tax,
    freight,
    freightTax,
    total: taxable.plus(freight).plus(tax),
  };
}

/** Indian GST state codes (first two digits of a GSTIN). */
export const STATE_CODES: Record<string, string> = {
  "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh", "05": "Uttarakhand",
  "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh", "10": "Bihar", "11": "Sikkim",
  "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur", "15": "Mizoram", "16": "Tripura", "17": "Meghalaya",
  "18": "Assam", "19": "West Bengal", "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh",
  "24": "Gujarat", "26": "Dadra and Nagar Haveli and Daman and Diu", "27": "Maharashtra", "29": "Karnataka",
  "30": "Goa", "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry",
  "35": "Andaman and Nicobar Islands", "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh", "97": "Other Territory",
};

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** Format check only (and state code). It does not confirm the GSTIN is registered. */
export function validateGstin(gstin: string): string | null {
  const g = gstin.trim().toUpperCase();
  if (!GSTIN_RE.test(g)) return "GSTIN format looks wrong (expected 15 characters like 27AAACE1234F1Z5).";
  if (!STATE_CODES[g.slice(0, 2)]) return "GSTIN state code is not a valid Indian state code.";
  return null;
}

export function stateCodeFromGstin(gstin: string | null | undefined): string | null {
  if (!gstin) return null;
  const code = gstin.trim().slice(0, 2);
  return STATE_CODES[code] ? code : null;
}
