"use client";
import { useState, useTransition } from "react";
import { Button, Input } from "@/components/ui";
import { cancelPurchase, setDelivered } from "../../purchases/actions";

export function CancelPurchaseButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      className="text-xs text-red-600 hover:underline disabled:opacity-50"
      onClick={() => {
        if (confirm("Cancel this purchase? It stays on record but no longer counts as a cost.")) start(() => cancelPurchase(id));
      }}
    >
      Cancel
    </button>
  );
}

export function DeliveredEditor({ itemId, delivered, required }: { itemId: string; delivered: string; required: string }) {
  const [value, setValue] = useState(delivered);
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  const save = (v: string) =>
    start(async () => {
      const r = await setDelivered(itemId, v);
      setMsg(r.error ?? "Saved");
      if (!r.error) setValue(v);
    });
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="text-slate-500">Delivered to client</span>
      <Input aria-label="Delivered quantity" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} className="h-8 w-20 text-xs" />
      <span className="text-slate-500">of {required}</span>
      <Button type="button" size="sm" variant="secondary" disabled={pending} onClick={() => save(value)}>Save</Button>
      {value !== required && (
        <button type="button" className="text-navy-700 underline" disabled={pending} onClick={() => save(required)}>All delivered</button>
      )}
      {msg && <span className={msg === "Saved" ? "text-emerald-700" : "text-red-600"}>{msg}</span>}
    </div>
  );
}
