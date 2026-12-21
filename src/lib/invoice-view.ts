import type { InvoiceLineRecord, InvoiceRecord } from "./data/invoices";
import { d, formatAmount } from "./finance/money";
import { amountInWords } from "./finance/words";
import { formatDate } from "./utils";

/** Everything printed on an invoice, as ready-to-show strings. Used by both the on-screen view and the PDF. */
export interface InvoiceView {
  title: string;
  draft: boolean;
  cancelled: boolean;
  seller: Record<string, string>;
  buyer: Record<string, string>;
  consignee: Record<string, string>;
  invoiceNo: string;
  invoiceDate: string;
  dateOfSupply: string;
  reverseCharge: string;
  transportMode: string;
  vehicleNo: string;
  placeOfSupply: string;
  showCgst: boolean;
  showIgst: boolean;
  lines: { sr: number; description: string; hsn: string; uom: string; qty: string; rate: string; amount: string; discount: string; taxable: string; cgstRate: string; cgst: string; sgstRate: string; sgst: string; igstRate: string; igst: string; total: string }[];
  totals: { amount: string; discount: string; taxable: string; cgst: string; sgst: string; igst: string; total: string };
  freight: string;
  afterTax: string;
  advance: string | null;
  grandTotal: string;
  amountInWords: string;
  paymentTerms: string;
  terms: string;
}

const dash = (v: string | number | null | undefined) => (d(v ?? 0).isZero() ? "-" : formatAmount(v ?? 0));

export function buildInvoiceView(inv: InvoiceRecord, lines: InvoiceLineRecord[]): InvoiceView {
  const intra = inv.tax_type === "intra_state";
  const inter = inv.tax_type === "inter_state";
  const lineTax = lines.reduce((a, l) => a.plus(l.total), d(0));
  const grand = d(inv.total).minus(inv.advance_inr);
  return {
    title: inv.kind === "proforma" ? "PROFORMA INVOICE" : "INVOICE",
    draft: inv.status === "draft",
    cancelled: inv.status === "cancelled",
    seller: inv.seller_snapshot,
    buyer: inv.buyer_snapshot,
    consignee: inv.consignee_snapshot,
    invoiceNo: inv.invoice_no ?? "DRAFT",
    invoiceDate: formatDate(inv.invoice_date).replace(/ /g, "-"),
    dateOfSupply: inv.date_of_supply ? formatDate(inv.date_of_supply).replace(/ /g, "-") : "",
    reverseCharge: inv.reverse_charge ? "Y" : "N",
    transportMode: inv.transport_mode,
    vehicleNo: inv.vehicle_no,
    placeOfSupply: inv.place_of_supply,
    showCgst: intra,
    showIgst: inter,
    lines: lines.map((l, i) => ({
      sr: i + 1,
      description: l.description,
      hsn: l.hsn_code,
      uom: l.uom === "Nos" ? "" : l.uom,
      qty: d(l.quantity).toString(),
      rate: formatAmount(l.rate),
      amount: formatAmount(l.amount),
      discount: formatAmount(l.discount),
      taxable: formatAmount(l.taxable_amount),
      cgstRate: intra ? d(l.gst_rate).div(2).toFixed(2) : "",
      cgst: intra ? formatAmount(l.cgst) : "",
      sgstRate: intra ? d(l.gst_rate).div(2).toFixed(2) : "",
      sgst: intra ? formatAmount(l.sgst) : "",
      igstRate: inter ? d(l.gst_rate).toFixed(2) : "",
      igst: inter ? formatAmount(l.igst) : "",
      total: formatAmount(l.total),
    })),
    totals: {
      amount: formatAmount(inv.amount),
      discount: formatAmount(inv.discount),
      taxable: formatAmount(inv.taxable_amount),
      cgst: dash(inv.cgst),
      sgst: dash(inv.sgst),
      igst: dash(inv.igst),
      total: formatAmount(lineTax),
    },
    freight: dash(inv.freight_inr),
    afterTax: formatAmount(inv.total),
    advance: d(inv.advance_inr).gt(0) ? formatAmount(inv.advance_inr) : null,
    grandTotal: formatAmount(grand),
    amountInWords: amountInWords(grand),
    paymentTerms: inv.payment_terms,
    terms: inv.terms,
  };
}
