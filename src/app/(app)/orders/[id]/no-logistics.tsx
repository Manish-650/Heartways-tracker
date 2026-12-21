"use client";
import { useState, useTransition } from "react";
import { setNoLogistics } from "../../analytics/actions";

export function NoLogisticsToggle({ itemId, value }: { itemId: string; value: boolean }) {
  const [checked, setChecked] = useState(value); // ticks straight away; rolls back if saving fails
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  return (
    <div>
      <label className="flex items-center gap-2 text-xs text-slate-600">
        <input
          type="checkbox"
          checked={checked}
          disabled={pending}
          onChange={(e) => {
            const v = e.target.checked;
            setChecked(v);
            setError("");
            start(async () => {
              const r = await setNoLogistics(itemId, v);
              if (r?.error) {
                setChecked(!v);
                setError(r.error);
              }
            });
          }}
        />
        No shipping cost: delivered without the logistics company (e.g. bought in India, sent straight to the client)
      </label>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}
