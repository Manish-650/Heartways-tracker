import type { InvoiceView } from "@/lib/invoice-view";

/** On-screen invoice, laid out like Heartways' existing invoices. */
export function InvoiceDocument({ v }: { v: InvoiceView }) {
  const s = v.seller;
  const partyBlock = (title: string, p: Record<string, string>) => (
    <div className="border-r border-slate-400 p-2 last:border-r-0">
      <p className="font-semibold">{title}</p>
      <p><b>Name:</b> {p.name}</p>
      <p className="whitespace-pre-line"><b>Address:</b> {p.address}</p>
      {p.phone && <p>Mo No. {p.phone}</p>}
      <p><b>GSTIN:</b> {p.gstin || "—"}</p>
      <p className="flex justify-between"><span><b>State:</b> {p.state}</span><span><b>State Code:</b> {p.state_code}</span></p>
    </div>
  );
  const cols = ["Sr. No.", "Name Of Product/Service", "HSN/SAC", "UOM", "Qty", "Rate", "Amount", "Less: Discount", "Taxable Amount"];
  return (
    <div className="relative mx-auto max-w-[1100px] overflow-x-auto bg-white text-[11px] leading-snug text-slate-900">
      {(v.draft || v.cancelled) && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="-rotate-12 text-7xl font-bold tracking-widest text-slate-200/80">{v.cancelled ? "CANCELLED" : "DRAFT"}</span>
        </div>
      )}
      <div className="min-w-[960px] border border-slate-500">
        <div className="relative border-b border-slate-500 p-2 text-center">
          {s.logo_url && <img src={s.logo_url} alt="Logo" className="absolute left-2 top-1/2 h-12 max-w-[140px] -translate-y-1/2 object-contain" />}
          <p className="text-lg font-bold">{s.name}</p>
          <p>{[s.address, s.city, s.state, s.pincode && `India - ${s.pincode}`].filter(Boolean).join(", ")}{s.phone && ` M.${s.phone}`}{s.email && ` · ${s.email}`}</p>
        </div>
        <div className="grid grid-cols-3 items-center border-b border-slate-500 p-2">
          <p className="font-semibold">GSTIN: {s.gstin}</p>
          <p className="text-center text-base font-bold">{v.title}</p>
          <div className="text-right text-[10px]"><p>Original for Recipient</p><p>Duplicate of Supplier/Transporter</p><p>Triplicate for Supplier</p></div>
        </div>
        <div className="grid grid-cols-2 border-b border-slate-500">
          <div className="space-y-0.5 border-r border-slate-400 p-2">
            <p><b>Reverse Charge:</b> {v.reverseCharge}</p>
            <p><b>Invoice No.:</b> {v.invoiceNo}</p>
            <p><b>Invoice Date:</b> {v.invoiceDate}</p>
            <p className="flex justify-between"><span><b>State:</b> {s.state}</span><span><b>State Code:</b> {s.state_code}</span></p>
          </div>
          <div className="space-y-0.5 p-2">
            <p><b>Transportation Mode:</b> {v.transportMode}</p>
            <p><b>Vehicle Number:</b> {v.vehicleNo}</p>
            <p><b>Date of Supply:</b> {v.dateOfSupply}</p>
            <p><b>Place of Supply:</b> {v.placeOfSupply}</p>
          </div>
        </div>
        <div className="grid grid-cols-2 border-b border-slate-500">
          {partyBlock("Details of Receiver | Billed to:", v.buyer)}
          {partyBlock("Details of Consignee | Shipped to:", v.consignee)}
        </div>
        <table className="w-full border-collapse text-[10.5px]">
          <thead>
            <tr className="border-b border-slate-400">
              {cols.map((c) => <th key={c} rowSpan={2} className="border-r border-slate-400 p-1 text-center font-semibold">{c}</th>)}
              <th colSpan={2} className="border-r border-slate-400 p-1">CGST</th>
              <th colSpan={2} className="border-r border-slate-400 p-1">SGST</th>
              <th colSpan={2} className="border-r border-slate-400 p-1">IGST</th>
              <th rowSpan={2} className="p-1">Total</th>
            </tr>
            <tr className="border-b border-slate-500">
              {["Rate", "Amount", "Rate", "Amount", "Rate", "Amount"].map((c, i) => <th key={i} className="border-r border-slate-400 p-1 font-normal">{c}</th>)}
            </tr>
          </thead>
          <tbody>
            {v.lines.map((l) => (
              <tr key={l.sr} className="border-b border-slate-300 align-middle">
                <td className="border-r border-slate-400 p-1 text-center">{l.sr}</td>
                <td className="w-[26%] border-r border-slate-400 p-1">{l.description}</td>
                <td className="border-r border-slate-400 p-1 text-center">{l.hsn}</td>
                <td className="border-r border-slate-400 p-1 text-center">{l.uom}</td>
                <td className="border-r border-slate-400 p-1 text-center">{l.qty}</td>
                {[l.rate, l.amount, l.discount, l.taxable, l.cgstRate, l.cgst, l.sgstRate, l.sgst, l.igstRate, l.igst].map((x, i) => (
                  <td key={i} className="border-r border-slate-400 p-1 text-right tabular-nums">{x}</td>
                ))}
                <td className="p-1 text-right tabular-nums">{l.total}</td>
              </tr>
            ))}
            <tr className="border-y border-slate-500 font-semibold">
              <td colSpan={6} className="border-r border-slate-400 p-1 text-center">Total</td>
              <td className="border-r border-slate-400 p-1 text-right tabular-nums">{v.totals.amount}</td>
              <td className="border-r border-slate-400 p-1 text-right tabular-nums">{v.totals.discount}</td>
              <td className="border-r border-slate-400 p-1 text-right tabular-nums">{v.totals.taxable}</td>
              <td colSpan={2} className="border-r border-slate-400 p-1 text-right tabular-nums">{v.totals.cgst}</td>
              <td colSpan={2} className="border-r border-slate-400 p-1 text-right tabular-nums">{v.totals.sgst}</td>
              <td colSpan={2} className="border-r border-slate-400 p-1 text-right tabular-nums">{v.totals.igst}</td>
              <td className="p-1 text-right tabular-nums">{v.totals.total}</td>
            </tr>
          </tbody>
        </table>
        <div className="grid grid-cols-2">
          <div className="space-y-1 border-r border-slate-400 p-2">
            <p className="font-semibold">Bank Details: {s.bank_name}</p>
            <p className="flex justify-between"><span>Bank Account Number</span><span className="tabular-nums">{s.bank_account_no}</span></p>
            <p className="flex justify-between"><span>IFSC Code</span><span>{s.bank_ifsc}</span></p>
            {s.bank_branch && <p className="flex justify-between"><span>Branch</span><span>{s.bank_branch}</span></p>}
            <p className="pt-2 font-semibold">Terms and Conditions:</p>
            <p>Payment Terms: {v.paymentTerms}</p>
            <p className="whitespace-pre-line">{v.terms}</p>
          </div>
          <div>
            {[["Carriage & Freight", v.freight], ["Total Amount After Tax", v.afterTax], ...(v.advance ? [["Advance Received", v.advance]] : []), ["Reverse Charge", "-"]].map(([k, val]) => (
              <p key={k} className="flex justify-between border-b border-slate-300 px-2 py-1"><span>{k}</span><span className="tabular-nums">{val}</span></p>
            ))}
            <p className="flex justify-between border-b border-slate-500 px-2 py-1 font-bold"><span>Total Amount After Tax &amp; Reverse Charge</span><span className="tabular-nums">{v.grandTotal}</span></p>
            <p className="border-b border-slate-300 px-2 py-1 text-[10px]">{v.amountInWords}</p>
            <p className="px-2 pt-1 text-[10px]">Certified that the particulars given above are true and correct</p>
            <p className="px-2 pt-2 text-right font-semibold">For: {s.name}</p>
            {s.signature_url ? <img src={s.signature_url} alt="Company stamp" className="ml-auto mr-4 h-20 w-20 object-contain" /> : <div className="h-10" />}
            <p className="px-2 pb-2 text-right">Authorized Signatory</p>
          </div>
        </div>
      </div>
    </div>
  );
}
