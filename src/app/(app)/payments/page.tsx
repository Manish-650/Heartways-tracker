import { ComingSoon } from "../coming-soon";

export const metadata = { title: "Payments" };

export default function Page() {
  return <ComingSoon title="Payments" milestone={4} items={["Multiple payments per invoice", "Unpaid / partially paid / fully paid / overdue", "Reversals instead of deletion", "Automatic order closing"]} />;
}
