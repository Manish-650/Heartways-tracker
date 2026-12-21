"use client";
import { useState, useTransition } from "react";
import { Alert, Button, Select } from "@/components/ui";
import { ORDER_STATUS_LABEL, ORDER_STATUSES, type OrderStatus } from "@/lib/finance/status";
import { cancelOrder, overrideStatus, reopenOrder, setQuotationConfirmed } from "../actions";

export function OrderActions({
  orderId,
  status,
  overridden,
  suggested,
  quotationConfirmed,
  cancelled,
}: {
  orderId: string;
  status: OrderStatus;
  overridden: boolean;
  suggested: OrderStatus;
  quotationConfirmed: boolean;
  cancelled: boolean;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");

  if (cancelled) {
    return (
      <Button variant="secondary" disabled={pending} onClick={() => start(() => reopenOrder(orderId))}>
        Reopen order
      </Button>
    );
  }

  return (
    <div className="space-y-3">
      {error && <Alert tone="red">{error}</Alert>}
      <div className="flex flex-wrap gap-2">
        {!quotationConfirmed && (
          <Button variant="success" size="sm" disabled={pending} onClick={() => start(() => setQuotationConfirmed(orderId, true))}>
            Mark quotation confirmed
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          className="text-red-600"
          disabled={pending}
          onClick={() => {
            const reason = prompt("Why is this order being cancelled? (kept in the order notes)");
            if (reason === null) return;
            start(async () => {
              const r = await cancelOrder(orderId, reason);
              if (r?.error) setError(r.error);
            });
          }}
        >
          Cancel order
        </Button>
      </div>
      <div>
        <label className="mb-1 block text-xs font-medium text-slate-600">Status</label>
        <Select
          value={overridden ? status : "auto"}
          disabled={pending}
          aria-label="Order status"
          onChange={(e) => start(() => overrideStatus(orderId, e.target.value))}
          className="h-9"
        >
          <option value="auto">Automatic ({ORDER_STATUS_LABEL[suggested]})</option>
          {ORDER_STATUSES.filter((s) => s !== "cancelled").map((s) => (
            <option key={s} value={s}>
              Set manually: {ORDER_STATUS_LABEL[s]}
            </option>
          ))}
        </Select>
        <p className="mt-1 text-xs text-slate-500">
          {overridden ? "Set manually. The change is in the audit log." : "Worked out from purchases, deliveries, invoices and payments."}
        </p>
      </div>
    </div>
  );
}
