"use client";
import { useState, useTransition } from "react";
import { Alert, Button } from "@/components/ui";
import { finaliseShipment, markShipmentDelivered, reopenShipment } from "../actions";

export function ShipmentActions({ id, status, isOwner, delivered, canFinalise }: { id: string; status: string; isOwner: boolean; delivered: boolean; canFinalise: boolean }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ tone: "red" | "green"; text: string } | null>(null);
  const run = (fn: () => Promise<{ error?: string }>, ok: string) =>
    start(async () => {
      const r = await fn();
      setMsg(r.error ? { tone: "red", text: r.error } : { tone: "green", text: ok });
    });
  return (
    <div className="space-y-3">
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <div className="flex flex-wrap gap-2">
        {status !== "finalised" && (
          <Button
            variant="success"
            disabled={pending || !canFinalise}
            title={canFinalise ? "" : "Fill in every weight first"}
            onClick={() => {
              if (confirm("Finalise the cost split? Profit for these products becomes final once they're fully purchased. Only the owner can reopen it.")) run(() => finaliseShipment(id), "Cost finalised.");
            }}
          >
            Finalise cost
          </Button>
        )}
        {!delivered && (status === "arrived" || status === "finalised") && (
          <Button variant="secondary" disabled={pending} onClick={() => run(() => markShipmentDelivered(id), "Marked as delivered to the client.")}>
            Mark contents delivered to client
          </Button>
        )}
        {status === "finalised" && isOwner && (
          <Button
            variant="ghost"
            disabled={pending}
            onClick={() => {
              if (confirm("Reopen this shipment? The cost split is cleared and affected profits go back to estimated until you finalise again. This is recorded in the audit log.")) run(() => reopenShipment(id), "Reopened.");
            }}
          >
            Reopen
          </Button>
        )}
      </div>
    </div>
  );
}
