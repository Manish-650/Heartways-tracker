import { ComingSoon } from "../coming-soon";

export const metadata = { title: "Sales & Invoices" };

export default function Page() {
  return <ComingSoon title="Sales & Invoices" milestone={4} items={["Invoices in your current layout, M-series numbering from 19", "IGST or CGST+SGST chosen automatically", "PDF download and amount in words", "Sent date and status history"]} />;
}
