import { invoiceTotals, type InvoiceLineInput, type TaxType } from "./finance/gst";
import { d, r2, type Num } from "./finance/money";

export interface EditableLine {
  order_item_id: string | null;
  description: string;
  hsn_code: string;
  uom: string;
  quantity: string;
  rate: string;
  discount: string;
  gst_rate: string;
}

export interface Party {
  name: string;
  address: string;
  city?: string;
  state: string;
  state_code: string;
  pincode?: string;
  gstin: string;
  phone?: string;
}

export interface SellerSnapshot extends Party {
  pan?: string;
  email?: string;
  bank_name?: string;
  bank_account_name?: string;
  bank_account_no?: string;
  bank_ifsc?: string;
  bank_branch?: string;
  payable_at?: string;
  logo_url?: string | null;
  signature_url?: string | null;
}

const n0 = (v: string) => (v && Number.isFinite(Number(v)) ? v : "0");

/** One place that turns editable invoice lines into stored figures, using the tested GST engine. */
export function computeInvoice(lines: EditableLine[], taxType: TaxType, freight: Num, freightTaxable: boolean, freightGstRate: Num) {
  const inputs: InvoiceLineInput[] = lines.map((l) => ({ quantity: n0(l.quantity), rate: n0(l.rate), discount: n0(l.discount), gstRate: n0(l.gst_rate) }));
  const t = invoiceTotals(inputs, taxType, { freight: r2(freight), freightTaxable, freightGstRate });
  return {
    totals: t,
    rows: lines.map((l, i) => ({
      order_item_id: l.order_item_id,
      description: l.description.trim(),
      hsn_code: l.hsn_code.trim(),
      uom: l.uom.trim() || "Nos",
      quantity: d(n0(l.quantity)).toString(),
      rate: r2(n0(l.rate)).toFixed(2),
      amount: t.lines[i].amount.toFixed(2),
      discount: t.lines[i].discount.toFixed(2),
      taxable_amount: t.lines[i].taxable.toFixed(2),
      gst_rate: t.lines[i].gstRate.toFixed(2),
      cgst: t.lines[i].cgst.toFixed(2),
      sgst: t.lines[i].sgst.toFixed(2),
      igst: t.lines[i].igst.toFixed(2),
      total: t.lines[i].total.toFixed(2),
    })),
    header: {
      amount: t.amount.toFixed(2),
      discount: t.discount.toFixed(2),
      taxable_amount: t.taxable.toFixed(2),
      cgst: t.cgst.toFixed(2),
      sgst: t.sgst.toFixed(2),
      igst: t.igst.toFixed(2),
      total: t.total.toFixed(2),
    },
  };
}

export function addDays(date: string, days: number): string {
  const dt = new Date(`${date}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}
