import { ComingSoon } from "../coming-soon";

export const metadata = { title: "Products" };

export default function Page() {
  return <ComingSoon title="Products" milestone={5} items={["Reusable product catalogue", "Past purchase prices and suppliers", "Historical landed cost and margin"]} />;
}
