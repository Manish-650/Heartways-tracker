import { ComingSoon } from "../coming-soon";

export const metadata = { title: "Logistics" };

export default function Page() {
  return <ComingSoon title="Logistics" milestone={2} items={["Combined shipping + customs expense per shipment", "Weight-based cost split with rounding fix", "Warnings for missing weights", "Tracking number and arrival dates"]} />;
}
