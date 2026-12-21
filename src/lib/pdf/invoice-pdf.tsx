import "server-only";
import path from "node:path";
import { Document, Font, Image, Page, renderToBuffer, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { InvoiceView } from "../invoice-view";

// DejaVu Sans Condensed: free licence (assets/fonts/DejaVu-LICENSE.txt); has ₹, ℉ and every character on past invoices.
let fontsReady = false;
function registerFonts() {
  if (fontsReady) return;
  const dir = path.join(process.cwd(), "assets", "fonts");
  Font.register({
    family: "DejaVu",
    fonts: [
      { src: path.join(dir, "DejaVuSansCondensed.ttf") },
      { src: path.join(dir, "DejaVuSansCondensed-Bold.ttf"), fontWeight: "bold" },
    ],
  });
  Font.registerHyphenationCallback((w) => [w]); // never hyphenate product names
  fontsReady = true;
}

const B = "0.6pt solid #555";
const b = "0.5pt solid #888";
const st = StyleSheet.create({
  page: { padding: 18, fontFamily: "DejaVu", fontSize: 7.4, color: "#111" },
  box: { border: B },
  row: { flexDirection: "row" },
  center: { textAlign: "center" },
  right: { textAlign: "right" },
  bold: { fontWeight: "bold" },
  cell: { padding: 2.5, borderRight: b, justifyContent: "center" },
  watermark: { position: "absolute", top: 230, left: 180, fontSize: 90, color: "#e5e7eb", transform: "rotate(-12deg)", fontWeight: "bold" },
});

// Column widths (points) for the item table, landscape A4 minus margins ≈ 806pt.
const W = { sr: 26, name: 196, hsn: 50, uom: 30, qty: 30, rate: 52, amount: 56, disc: 40, taxable: 56, r: 26, a: 46, total: 60 };

function Cell({ w, children, align = "right", bold, last }: { w: number; children?: React.ReactNode; align?: "left" | "right" | "center"; bold?: boolean; last?: boolean }) {
  return (
    <View style={[st.cell, { width: w, borderRight: last ? undefined : b }]}>
      <Text style={[{ textAlign: align }, bold ? st.bold : {}]}>{children}</Text>
    </View>
  );
}

function Party({ title, p, last }: { title: string; p: Record<string, string>; last?: boolean }) {
  return (
    <View style={{ width: "50%", padding: 4, borderRight: last ? undefined : b }}>
      <Text style={st.bold}>{title}</Text>
      <Text><Text style={st.bold}>Name: </Text>{p.name}</Text>
      <Text><Text style={st.bold}>Address: </Text>{p.address}</Text>
      {p.phone ? <Text>Mo No. {p.phone}</Text> : null}
      <Text><Text style={st.bold}>GSTIN: </Text>{p.gstin || "—"}</Text>
      <View style={[st.row, { justifyContent: "space-between" }]}>
        <Text><Text style={st.bold}>State: </Text>{p.state}</Text>
        <Text><Text style={st.bold}>State Code: </Text>{p.state_code}</Text>
      </View>
    </View>
  );
}

export function InvoicePdf({ v }: { v: InvoiceView }) {
  const s = v.seller;
  const taxCols = (l: { cgstRate: string; cgst: string; sgstRate: string; sgst: string; igstRate: string; igst: string }) => (
    <>
      <Cell w={W.r}>{l.cgstRate}</Cell><Cell w={W.a}>{l.cgst}</Cell>
      <Cell w={W.r}>{l.sgstRate}</Cell><Cell w={W.a}>{l.sgst}</Cell>
      <Cell w={W.r}>{l.igstRate}</Cell><Cell w={W.a}>{l.igst}</Cell>
    </>
  );
  return (
    <Document title={`${v.title} ${v.invoiceNo}`} author={s.name} creator="Heartways Business Tracker">
      <Page size="A4" orientation="landscape" style={st.page}>
        {(v.draft || v.cancelled) && <Text style={st.watermark} fixed>{v.cancelled ? "CANCELLED" : "DRAFT"}</Text>}
        <View style={st.box}>
          <View style={{ padding: 4, borderBottom: B, position: "relative", minHeight: s.logo_url ? 40 : undefined }}>
            {s.logo_url ? <Image src={s.logo_url} style={{ position: "absolute", left: 6, top: 3, height: 34, maxWidth: 110, objectFit: "contain" }} /> : null}
            <Text style={[st.center, st.bold, { fontSize: 13 }]}>{s.name}</Text>
            <Text style={st.center}>{[s.address, s.city, s.state, s.pincode && `India - ${s.pincode}`].filter(Boolean).join(", ")}{s.phone ? ` M.${s.phone}` : ""}{s.email ? ` · ${s.email}` : ""}</Text>
          </View>
          <View style={[st.row, { borderBottom: B, padding: 4, alignItems: "center" }]}>
            <Text style={[st.bold, { width: "33%" }]}>GSTIN: {s.gstin}</Text>
            <Text style={[st.bold, st.center, { width: "34%", fontSize: 11 }]}>{v.title}</Text>
            <View style={{ width: "33%" }}>
              <Text style={st.right}>Original for Recipient</Text>
              <Text style={st.right}>Duplicate of Supplier/Transporter</Text>
              <Text style={st.right}>Triplicate for Supplier</Text>
            </View>
          </View>
          <View style={[st.row, { borderBottom: B }]}>
            <View style={{ width: "50%", padding: 4, borderRight: b }}>
              <Text><Text style={st.bold}>Reverse Charge: </Text>{v.reverseCharge}</Text>
              <Text><Text style={st.bold}>Invoice No.: </Text>{v.invoiceNo}</Text>
              <Text><Text style={st.bold}>Invoice Date: </Text>{v.invoiceDate}</Text>
              <View style={[st.row, { justifyContent: "space-between" }]}>
                <Text><Text style={st.bold}>State: </Text>{s.state}</Text>
                <Text><Text style={st.bold}>State Code: </Text>{s.state_code}</Text>
              </View>
            </View>
            <View style={{ width: "50%", padding: 4 }}>
              <Text><Text style={st.bold}>Transportation Mode: </Text>{v.transportMode}</Text>
              <Text><Text style={st.bold}>Vehicle Number: </Text>{v.vehicleNo}</Text>
              <Text><Text style={st.bold}>Date of Supply: </Text>{v.dateOfSupply}</Text>
              <Text><Text style={st.bold}>Place of Supply: </Text>{v.placeOfSupply}</Text>
            </View>
          </View>
          <View style={[st.row, { borderBottom: B }]}>
            <Party title="Details of Receiver | Billed to:" p={v.buyer} />
            <Party title="Details of Consignee | Shipped to:" p={v.consignee} last />
          </View>

          {/* table header */}
          <View style={[st.row, { borderBottom: b }]}>
            <Cell w={W.sr} align="center" bold>Sr. No.</Cell>
            <Cell w={W.name} align="center" bold>Name Of Product/Service</Cell>
            <Cell w={W.hsn} align="center" bold>HSN/SAC</Cell>
            <Cell w={W.uom} align="center" bold>UOM</Cell>
            <Cell w={W.qty} align="center" bold>Qty</Cell>
            <Cell w={W.rate} align="center" bold>Rate</Cell>
            <Cell w={W.amount} align="center" bold>Amount</Cell>
            <Cell w={W.disc} align="center" bold>Less: Discount</Cell>
            <Cell w={W.taxable} align="center" bold>Taxable Amount</Cell>
            <View style={{ width: (W.r + W.a) * 3 }}>
              <View style={[st.row, { borderBottom: b }]}>
                <Cell w={W.r + W.a} align="center" bold>CGST</Cell>
                <Cell w={W.r + W.a} align="center" bold>SGST</Cell>
                <Cell w={W.r + W.a} align="center" bold>IGST</Cell>
              </View>
              <View style={st.row}>
                {["Rate", "Amount", "Rate", "Amount", "Rate", "Amount"].map((t, i) => <Cell key={i} w={i % 2 ? W.a : W.r} align="center">{t}</Cell>)}
              </View>
            </View>
            <Cell w={W.total} align="center" bold last>Total</Cell>
          </View>
          {v.lines.map((l) => (
            <View key={l.sr} style={[st.row, { borderBottom: b }]} wrap={false}>
              <Cell w={W.sr} align="center">{l.sr}</Cell>
              <Cell w={W.name} align="left">{l.description}</Cell>
              <Cell w={W.hsn} align="center">{l.hsn}</Cell>
              <Cell w={W.uom} align="center">{l.uom}</Cell>
              <Cell w={W.qty} align="center">{l.qty}</Cell>
              <Cell w={W.rate}>{l.rate}</Cell>
              <Cell w={W.amount}>{l.amount}</Cell>
              <Cell w={W.disc}>{l.discount}</Cell>
              <Cell w={W.taxable}>{l.taxable}</Cell>
              {taxCols(l)}
              <Cell w={W.total} last>{l.total}</Cell>
            </View>
          ))}
          <View style={[st.row, { borderBottom: B }]}>
            <Cell w={W.sr + W.name + W.hsn + W.uom + W.qty + W.rate} align="center" bold>Total</Cell>
            <Cell w={W.amount} bold>{v.totals.amount}</Cell>
            <Cell w={W.disc} bold>{v.totals.discount}</Cell>
            <Cell w={W.taxable} bold>{v.totals.taxable}</Cell>
            <Cell w={W.r + W.a} bold>{v.totals.cgst}</Cell>
            <Cell w={W.r + W.a} bold>{v.totals.sgst}</Cell>
            <Cell w={W.r + W.a} bold>{v.totals.igst}</Cell>
            <Cell w={W.total} bold last>{v.totals.total}</Cell>
          </View>

          <View style={st.row} wrap={false}>
            <View style={{ width: "50%", padding: 4, borderRight: b }}>
              <Text style={st.bold}>Bank Details: {s.bank_name}</Text>
              <View style={[st.row, { justifyContent: "space-between" }]}><Text>Bank Account Number</Text><Text>{s.bank_account_no}</Text></View>
              <View style={[st.row, { justifyContent: "space-between" }]}><Text>IFSC Code</Text><Text>{s.bank_ifsc}</Text></View>
              {s.bank_branch ? <View style={[st.row, { justifyContent: "space-between" }]}><Text>Branch</Text><Text>{s.bank_branch}</Text></View> : null}
              <Text style={[st.bold, { marginTop: 6 }]}>Terms and Conditions:</Text>
              <Text>Payment Terms: {v.paymentTerms}</Text>
              <Text>{v.terms}</Text>
            </View>
            <View style={{ width: "50%" }}>
              {[["Carriage & Freight", v.freight], ["Total Amount After Tax", v.afterTax], ...(v.advance ? [["Advance Received", v.advance]] : []), ["Reverse Charge", "-"]].map(([k, val]) => (
                <View key={k} style={[st.row, { justifyContent: "space-between", padding: 3, borderBottom: b }]}><Text>{k}</Text><Text>{val}</Text></View>
              ))}
              <View style={[st.row, { justifyContent: "space-between", padding: 3, borderBottom: B }]}>
                <Text style={st.bold}>Total Amount After Tax & Reverse Charge</Text>
                <Text style={st.bold}>{v.grandTotal}</Text>
              </View>
              <Text style={{ padding: 3, borderBottom: b, fontSize: 7 }}>{v.amountInWords}</Text>
              <Text style={{ padding: 3, fontSize: 7 }}>Certified that the particulars given above are true and correct</Text>
              <Text style={[st.right, st.bold, { paddingHorizontal: 4, marginTop: 4 }]}>For: {s.name}</Text>
              {s.signature_url ? <Image src={s.signature_url} style={{ width: 58, height: 58, marginLeft: "auto", marginRight: 14 }} /> : <View style={{ height: 30 }} />}
              <Text style={[st.right, { padding: 4 }]}>Authorized Signatory</Text>
            </View>
          </View>
        </View>
      </Page>
    </Document>
  );
}

export async function renderInvoicePdf(v: InvoiceView): Promise<Buffer> {
  registerFonts();
  return renderToBuffer(<InvoicePdf v={v} />);
}
