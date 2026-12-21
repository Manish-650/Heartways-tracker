import { formatINR as formatINRStatus } from "@/lib/finance/money";
import { Badge } from "@/components/ui";
import { ORDER_STATUS_LABEL, orderProgress, type OrderStatus, type PaymentStatus } from "@/lib/finance/status";

const ORDER_TONE: Record<OrderStatus, "neutral" | "green" | "red" | "orange" | "blue" | "navy"> = {
  order_received: "neutral",
  quotation_confirmed: "neutral",
  procurement_pending: "orange",
  partially_purchased: "orange",
  fully_purchased: "blue",
  in_transit: "blue",
  delivered: "blue",
  invoice_generated: "navy",
  invoice_sent: "navy",
  partially_paid: "orange",
  completed: "green",
  cancelled: "red",
};

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return <Badge tone={ORDER_TONE[status]}>{ORDER_STATUS_LABEL[status]}</Badge>;
}

export function OrderProgress({ status }: { status: OrderStatus }) {
  const p = orderProgress(status);
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100" title={`${p}%`}>
      <div className={status === "completed" ? "h-full bg-emerald-500" : "h-full bg-navy-600"} style={{ width: `${p}%` }} />
    </div>
  );
}

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  const map = {
    unpaid: ["Unpaid", "orange"],
    partially_paid: ["Partially paid", "orange"],
    fully_paid: ["Fully paid", "green"],
    overdue: ["Overdue", "red"],
  } as const;
  const [label, tone] = map[status];
  return <Badge tone={tone}>{label}</Badge>;
}

export function BasisBadge({ basis }: { basis: "estimated" | "final" }) {
  return basis === "final" ? <Badge tone="green">Final</Badge> : <Badge tone="orange">Estimated</Badge>;
}

/** Gross profit in lists: hidden (with a label) for orders whose costs haven't been entered. */
export function ProfitCell({ excluded, value, basis }: { excluded: boolean; value: import("decimal.js").default; basis: "estimated" | "final" }) {
  if (excluded) return <Badge tone="neutral">Costs not entered</Badge>;
  const v = value;
  return (
    <>
      <span className={"tabular-nums " + (v.isNegative() ? "text-red-600" : "text-emerald-700")}>{formatINRStatus(v)}</span>
      {basis === "estimated" && <div className="text-[11px] text-amber-700">estimated</div>}
    </>
  );
}
