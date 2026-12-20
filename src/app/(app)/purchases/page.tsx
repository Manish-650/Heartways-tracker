import { ComingSoon } from "../coming-soon";

export const metadata = { title: "Purchase Tracker" };

export default function Page() {
  return <ComingSoon title="Purchase Tracker" milestone={2} items={["Multiple purchase entries per product", "USD/INR with locked exchange-rate snapshots", "Actual INR debited (card forex markup)", "Supplier and marketplace per entry"]} />;
}
