import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink, Pencil } from "lucide-react";
import { Money } from "@/components/money";
import { BasisBadge, OrderProgress, OrderStatusBadge, PaymentStatusBadge } from "@/components/status";
import { Alert, Badge, buttonClass, Card, CardBody, CardHeader, EmptyState, PageHeader, Table, Td, Th } from "@/components/ui";
import { loadOrderFinancials } from "@/lib/data/financials";
import { getSettings } from "@/lib/data/settings";
import { invoiceTotals, taxTypeFor } from "@/lib/finance/gst";
import { d, formatINR, formatPct, type Num } from "@/lib/finance/money";
import { createClient } from "@/lib/supabase/server";
import type { Client, Order } from "@/lib/types";
import { cn, formatDate, marketplaceLabel } from "@/lib/utils";
import { OrderActions } from "./order-actions";
import { CostsNotEnteredNotice } from "./costs-flag";
import { NoLogisticsToggle } from "./no-logistics";
import { OverheadForm, OverheadList, type OverheadRow } from "@/components/overheads";
import { can, getProfile } from "@/lib/auth";
import { todayISO } from "@/lib/utils";
import { CancelPurchaseButton, DeliveredEditor } from "./item-controls";
import { convertPurchase } from "@/lib/finance/currency";
import { formatUSD } from "@/lib/finance/money";
import type { Shipment, ShipmentItem } from "@/lib/types";

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase.from("orders").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  const order = data as Order;
  const [[f], { data: clientData }, settings] = await Promise.all([
    loadOrderFinancials(supabase, [order]),
    supabase.from("clients").select("*").eq("id", order.client_id).single(),
    getSettings(supabase),
  ]);
  const client = clientData as Client;
  if (!order.status_overridden && order.status !== f.suggestedStatus) {
    await supabase
      .from("orders")
      .update({ status: f.suggestedStatus, completed_at: f.suggestedStatus === "completed" ? new Date().toISOString() : null })
      .eq("id", order.id);
    order.status = f.suggestedStatus;
  }
  const p = f.profit;
  const taxType = taxTypeFor(settings.state_code, client.state_code) ?? "inter_state";
  const gst = invoiceTotals(f.items.map((i) => ({ quantity: i.quantity, rate: i.unit_price_inr, gstRate: settings.default_gst_rate })), taxType);
  const missingWeights = f.items.filter((i) => !i.unit_weight_kg && !i.no_logistics);
  const [{ data: ohRows }, profile] = await Promise.all([
    supabase.from("overheads").select("*").eq("order_id", order.id).order("expense_date"),
    getProfile(),
  ]);
  const canFinance = profile ? can(profile, "finance") : false;
  const { data: shipRows } = f.items.length
    ? await supabase.from("shipment_items").select("*, shipment:shipments(id, shipment_no, status, provider)").in("order_item_id", f.items.map((i) => i.id))
    : { data: [] };
  const shipmentsFor = (itemId: string) =>
    ((shipRows ?? []) as (ShipmentItem & { shipment: Pick<Shipment, "id" | "shipment_no" | "status" | "provider"> })[]).filter((r) => r.order_item_id === itemId);
  const totalWeight = f.items.reduce((a, i) => (i.unit_weight_kg ? a.plus(d(i.quantity).times(i.unit_weight_kg)) : a), d(0));

  return (
    <>
      <PageHeader
        title={order.order_no}
        description={`${client.company_name} · Ordered ${formatDate(order.order_date)}${order.expected_delivery_date ? ` · Client expects ${formatDate(order.expected_delivery_date)}` : ""}`}
        actions={
          order.status !== "cancelled" && (
            <Link href={`/orders/${order.id}/edit`} className={buttonClass("secondary")}>
              <Pencil className="h-4 w-4" /> Edit order
            </Link>
          )
        }
      />

      <div className="mb-5 grid items-start gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardBody>
            <div className="flex flex-wrap items-center gap-2">
              <OrderStatusBadge status={order.status} />
              {order.quotation_confirmed ? <Badge tone="green">Quotation confirmed</Badge> : <Badge>Quotation not confirmed</Badge>}
              <BasisBadge basis={p.basis} />
            </div>
            <div className="mt-3"><OrderProgress status={order.status} /></div>
            {order.notes && <p className="mt-3 whitespace-pre-line text-sm text-slate-600">{order.notes}</p>}
            <div className="mt-3 space-y-2">
              {order.costs_not_entered && <CostsNotEnteredNotice orderId={order.id} />}
              {missingWeights.length > 0 && !order.costs_not_entered && (
                <Alert>Weight missing for: {missingWeights.map((i) => i.product_name).join(", ")}. Logistics cost can&apos;t be split until it&apos;s filled in.</Alert>
              )}
              {f.allocationWarnings.map((w) => <Alert key={w}>{w}</Alert>)}
            </div>
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <OrderActions
              orderId={order.id}
              status={order.status}
              overridden={order.status_overridden}
              suggested={f.suggestedStatus}
              quotationConfirmed={order.quotation_confirmed}
              cancelled={order.status === "cancelled"}
            />
          </CardBody>
        </Card>
      </div>

      <Card className="mb-5">
        <CardHeader title="Products and landed cost" description={`Total weight ${totalWeight.toString()} kg. Record purchases and deliveries below; logistics costs come from Logistics.`} />
        <div className="divide-y divide-slate-100 md:hidden">
          {f.items.map((item) => {
            const r = p.items.find((x) => x.id === item.id)!;
            return (
              <div key={item.id} className="space-y-2 px-4 py-3 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-medium text-slate-900">{item.product_name}</p>
                    <p className="text-xs text-slate-500">
                      {d(item.quantity).toString()} {item.uom} × {formatINR(item.unit_price_inr)}
                      {item.hsn_code && ` · HSN ${item.hsn_code}`}
                    </p>
                  </div>
                  <div className="text-right">
                    <Money value={r.grossProfit} profit className="font-semibold" />
                    <p className="text-xs text-slate-500">{formatPct(r.marginPct)} margin</p>
                  </div>
                </div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                  <dt className="text-slate-500">Purchased</dt>
                  <dd className={cn("text-right tabular-nums", !r.fullyProcured && "text-amber-700")}>{r.purchasedQty.toString()} / {r.requiredQty.toString()}</dd>
                  <dt className="text-slate-500">Purchase cost</dt>
                  <dd className="text-right"><Money value={r.purchaseCostInr} /></dd>
                  <dt className="text-slate-500">Logistics</dt>
                  <dd className="text-right"><Money value={r.logisticsInr} /></dd>
                  <dt className="text-slate-500">Landed / unit</dt>
                  <dd className="text-right">{r.landedCostPerUnit ? <Money value={r.landedCostPerUnit} /> : "—"}</dd>
                  <dt className="text-slate-500">Profit / unit · markup</dt>
                  <dd className="text-right">{r.profitPerUnit ? <Money value={r.profitPerUnit} profit /> : "—"} · {formatPct(r.markupPct)}</dd>
                  <dt className="text-slate-500">Weight / unit</dt>
                  <dd className="text-right">{item.unit_weight_kg ? `${d(item.unit_weight_kg).toString()} kg` : <Badge tone="orange">Missing</Badge>}</dd>
                </dl>
                {item.product_url && (
                  <a href={item.product_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-navy-700 underline">
                    Client link <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            );
          })}
        </div>
        <Table wrapperClassName="hidden md:block">
          <thead>
            <tr>
              <Th>Product</Th>
              <Th className="text-right">Qty</Th>
              <Th className="text-right">Price / unit</Th>
              <Th className="text-right">Weight</Th>
              <Th className="text-right">Purchased</Th>
              <Th className="text-right">Purchase cost</Th>
              <Th className="text-right">Logistics</Th>
              <Th className="text-right">Landed / unit</Th>
              <Th className="text-right">Profit / unit</Th>
              <Th className="text-right">Profit</Th>
              <Th className="text-right">Margin</Th>
              <Th className="text-right">Markup</Th>
            </tr>
          </thead>
          <tbody>
            {f.items.map((item) => {
              const r = p.items.find((x) => x.id === item.id)!;
              return (
                <tr key={item.id}>
                  <Td className="min-w-[200px]">
                    <div className="flex gap-3">
                      {item.image_url && <img src={item.image_url} alt="" className="h-10 w-10 shrink-0 rounded border border-slate-200 object-cover" />}
                      <div>
                        <p className="font-medium text-slate-900">{item.product_name}</p>
                        <p className="text-xs text-slate-500">
                          {[item.hsn_code && `HSN ${item.hsn_code}`, item.marketplace && marketplaceLabel(item.marketplace), item.expected_delivery_date && `Due ${formatDate(item.expected_delivery_date)}`].filter(Boolean).join(" · ")}
                        </p>
                        {item.product_url && (
                          <a href={item.product_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-navy-700 underline">
                            Client link <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  </Td>
                  <Td className="text-right tabular-nums">{d(item.quantity).toString()} {item.uom}</Td>
                  <Td className="text-right"><Money value={item.unit_price_inr} /></Td>
                  <Td className="text-right tabular-nums">{item.unit_weight_kg ? `${d(item.unit_weight_kg).toString()} kg` : item.no_logistics ? "—" : <Badge tone="orange">Missing</Badge>}</Td>
                  <Td className={cn("text-right tabular-nums", !r.fullyProcured && "text-amber-700")}>{r.purchasedQty.toString()} / {r.requiredQty.toString()}</Td>
                  <Td className="text-right"><Money value={r.purchaseCostInr} /></Td>
                  <Td className="text-right"><Money value={r.logisticsInr} /></Td>
                  <Td className="text-right">{r.landedCostPerUnit ? <Money value={r.landedCostPerUnit} /> : "—"}</Td>
                  <Td className="text-right">{r.profitPerUnit ? <Money value={r.profitPerUnit} profit /> : "—"}</Td>
                  <Td className="text-right"><Money value={r.grossProfit} profit /></Td>
                  <Td className="text-right tabular-nums">{formatPct(r.marginPct)}</Td>
                  <Td className="text-right tabular-nums">{formatPct(r.markupPct)}</Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      </Card>

      <Card className="mb-5">
        <CardHeader title="Purchases, shipping and delivery" description="Each product can be bought in several batches, from different suppliers and in different currencies." />
        <div className="divide-y divide-slate-100">
          {f.items.map((item) => {
            const r = p.items.find((x) => x.id === item.id)!;
            const purchases = f.purchases.filter((x) => x.order_item_id === item.id);
            const ships = shipmentsFor(item.id);
            return (
              <div key={item.id} id={`item-${item.id}`} className="space-y-3 px-4 py-4 sm:px-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-medium text-slate-900">{item.product_name}</p>
                    <p className={cn("text-xs", r.fullyProcured ? "text-emerald-700" : "text-amber-700")}>
                      Bought {r.purchasedQty.toString()} of {r.requiredQty.toString()}{r.fullyProcured ? " · fully purchased" : ""}
                    </p>
                  </div>
                  {order.status !== "cancelled" && (
                    <Link href={`/purchases/new?item=${item.id}`} className={buttonClass(r.fullyProcured ? "secondary" : "primary", "sm")}>Record purchase</Link>
                  )}
                </div>
                {purchases.length > 0 && (
                  <ul className="space-y-1.5 text-sm">
                    {purchases.map((pu) => {
                      const c = convertPurchase({ quantity: pu.quantity, unitPrice: pu.unit_price, currency: pu.currency, exchangeRate: pu.exchange_rate, actualInr: pu.amount_inr_actual });
                      return (
                        <li key={pu.id} className={cn("flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg bg-slate-50 px-3 py-2", pu.status === "cancelled" && "opacity-50 line-through")}>
                          <span>
                            {formatDate(pu.purchase_date)} · {pu.supplier_name || "—"} · {d(pu.quantity).toString()} × {pu.currency === "USD" ? `${formatUSD(pu.unit_price)} @ ₹${d(pu.exchange_rate).toString()}` : formatINR(pu.unit_price)}
                          </span>
                          <span className="flex items-center gap-3">
                            <Money value={c.costInr} className="font-medium" />
                            {c.usesActualInr && <Badge>actual ₹</Badge>}
                            <Badge tone={pu.status === "received" ? "green" : pu.status === "cancelled" ? "red" : "orange"}>{pu.status}</Badge>
                            {pu.status !== "cancelled" && (
                              <>
                                <Link href={`/purchases/${pu.id}`} className="text-xs text-navy-700 hover:underline">Edit</Link>
                                <CancelPurchaseButton id={pu.id} />
                              </>
                            )}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {ships.length > 0 && (
                  <p className="text-xs text-slate-600">
                    Shipped in:{" "}
                    {ships.map((sh, k) => (
                      <span key={sh.shipment_id}>
                        {k > 0 && ", "}
                        <Link href={`/logistics/${sh.shipment.id}`} className="text-navy-700 underline">{sh.shipment.shipment_no}</Link> ({d(sh.quantity).toString()} units, {sh.shipment.status === "finalised" ? `${formatINR(sh.allocated_cost_inr)} logistics` : sh.shipment.status.replace("_", " ")})
                      </span>
                    ))}
                  </p>
                )}
                {ships.length === 0 && order.status !== "cancelled" && <NoLogisticsToggle itemId={item.id} value={Boolean(item.no_logistics)} />}
                {order.status !== "cancelled" && <DeliveredEditor itemId={item.id} delivered={d(item.delivered_qty).toString()} required={d(item.quantity).toString()} />}
              </div>
            );
          })}
        </div>
      </Card>

      <Card className="mb-5">
        <CardHeader title="Other costs for this order" description="Packaging, courier to the client, bank charges… These reduce net profit, not gross profit." />
        <CardBody className="space-y-4">
          <OverheadList rows={(ohRows ?? []) as OverheadRow[]} canEdit={canFinance} />
          {canFinance && order.status !== "cancelled" && <OverheadForm orderId={order.id} today={todayISO()} />}
        </CardBody>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Profitability" description="GST is excluded: it belongs to the government, not to you." action={order.costs_not_entered ? <Badge>Costs not entered</Badge> : <BasisBadge basis={p.basis} />} />
          {order.costs_not_entered ? (
            <CardBody className="text-sm text-slate-600">Profit appears here once this order&apos;s purchase and shipping costs are entered. Sales (ex-GST): <Money value={p.sellingValue} className="font-medium" /></CardBody>
          ) : (
          <CardBody className="space-y-2 text-sm">
            <Line label="Sales (ex-GST)" value={p.sellingValue} />
            <Line label="Purchase cost" value={p.purchaseCostInr.neg()} />
            <Line label="Logistics (shipping + customs)" value={p.logisticsInr.neg()} />
            <Line label="Total landed cost" value={p.landedCost} strong />
            <Line label="Gross operating profit" value={p.grossProfit} strong profit />
            {!p.overheadsInr.isZero() && (
              <>
                <Line label="Overheads" value={p.overheadsInr.neg()} />
                <Line label="Net profit" value={p.netProfit} strong profit />
              </>
            )}
            <div className="grid grid-cols-2 gap-3 pt-2">
              <div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">Profit margin</p><p className="text-lg font-semibold tabular-nums">{formatPct(p.marginPct)}</p></div>
              <div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">Markup on cost</p><p className="text-lg font-semibold tabular-nums">{formatPct(p.markupPct)}</p></div>
            </div>
            {p.basis === "estimated" && (
              <p className="text-xs text-amber-700">Estimated until every product is fully purchased and the logistics cost is finalised.</p>
            )}
          </CardBody>
          )}
        </Card>
        <Card>
          <CardHeader title="Invoice value" description={taxType === "inter_state" ? `IGST: ${settings.state_code || "?"} → ${client.state_code || "?"}` : "CGST + SGST (same state)"} />
          <CardBody className="space-y-2 text-sm">
            <Line label="Subtotal (ex-GST)" value={gst.taxable} />
            {gst.igst.gt(0) && <Line label={`IGST @ ${settings.default_gst_rate}%`} value={gst.igst} />}
            {gst.cgst.gt(0) && <Line label="CGST" value={gst.cgst} />}
            {gst.sgst.gt(0) && <Line label="SGST" value={gst.sgst} />}
            <Line label="Invoice total" value={gst.total} strong />
          </CardBody>
          <div className="border-t border-slate-100">
            {f.invoices.length > 0 && (
              <Table>
                <tbody>
                  {f.invoices.map((i) => (
                    <tr key={i.id} className={i.status === "cancelled" ? "opacity-50" : ""}>
                      <Td>
                        <Link href={`/invoices/${i.id}`} className="font-medium text-navy-800 hover:underline">{i.invoice_no ?? "Draft"}</Link>
                        <div className="text-xs text-slate-500">{formatDate(i.invoice_date)}{i.kind === "proforma" && " · proforma"}</div>
                      </Td>
                      <Td className="text-right"><Money value={i.total} /></Td>
                      <Td>
                        {i.status === "draft" ? <Badge>Draft</Badge> : i.status === "cancelled" ? <Badge tone="red">Cancelled</Badge> : i.kind === "proforma" ? <Badge tone="orange">Proforma</Badge> : <PaymentStatusBadge status={i.payment.status} />}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
            {canFinance && order.status !== "cancelled" && (
              <CardBody className="flex flex-wrap gap-2">
                <Link href={`/invoices/new?order=${order.id}`} className={buttonClass("primary", "sm")}>Create invoice</Link>
                <Link href={`/invoices/new?order=${order.id}&kind=proforma`} className={buttonClass("secondary", "sm")}>Create proforma</Link>
              </CardBody>
            )}
            {f.invoices.length === 0 && !canFinance && <EmptyState title="No invoice yet" />}
          </div>
        </Card>
      </div>
    </>
  );
}

function Line({ label, value, strong, profit }: { label: string; value: Num | ReturnType<typeof d>; strong?: boolean; profit?: boolean }) {
  return (
    <div className={cn("flex justify-between gap-4", strong && "border-t border-slate-100 pt-2 font-semibold text-slate-900")}>
      <span className={strong ? "" : "text-slate-600"}>{label}</span>
      <Money value={value as Num} profit={profit} />
    </div>
  );
}
