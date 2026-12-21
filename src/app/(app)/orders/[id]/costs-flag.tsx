"use client";
import { useTransition } from "react";
import { Button } from "@/components/ui";
import { setCostsNotEntered } from "../actions";

export function CostsNotEnteredNotice({ orderId }: { orderId: string }) {
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-700">
      <span>Purchase and shipping costs for this order haven&apos;t been entered, so it&apos;s left out of all profit figures.</span>
      <Button size="sm" variant="secondary" disabled={pending} onClick={() => start(() => setCostsNotEntered(orderId, false))}>
        Costs are entered: include in profit
      </Button>
    </div>
  );
}
