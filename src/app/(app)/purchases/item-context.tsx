import { Card, CardBody } from "@/components/ui";
import { convertPurchase } from "@/lib/finance/currency";
import { d, formatINR, formatUSD, sum } from "@/lib/finance/money";
import type { Purchase } from "@/lib/types";
import { formatDate } from "@/lib/utils";

/** What's already bought for this product, plus the last prices paid for the same product on earlier orders. */
export function ItemContext({ item, purchases, history }: {
  item: { product_name: string; quantity: string; order: { order_no: string } };
  purchases: Purchase[];
  history: (Purchase & { order_no: string })[];
}) {
  const active = purchases.filter((p) => p.status !== "cancelled");
  const bought = sum(active.map((p) => p.quantity));
  return (
    <Card className="mb-5">
      <CardBody className="space-y-2 text-sm">
        <p className="font-medium text-slate-900">{item.product_name} <span className="font-normal text-slate-500">· {item.order.order_no}</span></p>
        <p className="text-slate-600">Client needs <b>{d(item.quantity).toString()}</b>, bought so far <b>{bought.toString()}</b>{bought.lt(d(item.quantity)) && <> · <span className="text-amber-700">{d(item.quantity).minus(bought).toString()} still to buy</span></>}</p>
        {history.length > 0 && (
          <div>
            <p className="text-xs font-medium text-slate-500">Earlier purchases of this product</p>
            <ul className="mt-1 space-y-0.5 text-xs text-slate-600">
              {history.map((h) => {
                const c = convertPurchase({ quantity: h.quantity, unitPrice: h.unit_price, currency: h.currency, exchangeRate: h.exchange_rate, actualInr: h.amount_inr_actual });
                return (
                  <li key={h.id}>
                    {formatDate(h.purchase_date)} · {h.supplier_name || "—"} · {h.currency === "USD" ? `${formatUSD(h.unit_price)} @ ₹${d(h.exchange_rate).toString()}` : formatINR(h.unit_price)} → {c.unitCostInr ? formatINR(c.unitCostInr) : "—"}/unit ({h.order_no})
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </CardBody>
    </Card>
  );
}
