import { ComingSoon } from "../coming-soon";

export const metadata = { title: "Profit & Analytics" };

export default function Page() {
  return <ComingSoon title="Profit & Analytics" milestone={5} items={["Monthly sales and profit charts", "Profit by client, product and supplier", "CSV and Excel exports", "Date filters incl. financial year"]} />;
}
