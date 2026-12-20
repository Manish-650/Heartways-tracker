"use client";
import { useTransition } from "react";
import { Badge, Td } from "@/components/ui";
import type { Profile } from "@/lib/types";
import { formatDate } from "@/lib/utils";
import { updateMember } from "./actions";

export function MemberRow({ p, isMe }: { p: Profile; isMe: boolean }) {
  const [pending, start] = useTransition();
  const act = (patch: Parameters<typeof updateMember>[1]) =>
    start(async () => {
      const r = await updateMember(p.id, patch);
      if (r.error) alert(r.error);
    });
  return (
    <tr className={pending ? "opacity-60" : ""}>
      <Td>
        <p className="font-medium text-slate-900">{p.full_name || "—"} {isMe && <span className="text-xs text-slate-500">(you)</span>}</p>
        <p className="text-xs text-slate-500">{p.email} · joined {formatDate(p.created_at)}</p>
      </Td>
      <Td>{p.role === "owner" ? <Badge tone="navy">Owner</Badge> : <Badge>Staff</Badge>}</Td>
      <Td>
        {isMe ? (
          <Badge tone="green">Active</Badge>
        ) : (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={p.active} disabled={pending} onChange={(e) => act({ active: e.target.checked })} />
            {p.active ? "Active" : "Locked"}
          </label>
        )}
      </Td>
      <Td>
        {p.role === "owner" ? (
          <span className="text-xs text-slate-500">Full access</span>
        ) : (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={Boolean(p.permissions?.finance)} disabled={pending} onChange={(e) => act({ finance: e.target.checked })} />
            Invoices & payments
          </label>
        )}
      </Td>
    </tr>
  );
}
