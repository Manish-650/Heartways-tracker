"use client";
import { useRef, useState } from "react";
import { Button } from "@/components/ui";

/** Max stored size of an image (as text) — keeps settings rows and invoices small. */
export const MAX_IMAGE_CHARS = 300_000;

/**
 * Pick an image; it is shrunk in the browser (longest side ≤ maxSide px, PNG keeps transparency) and stored
 * as text in a hidden field. No file storage service needed, and invoices keep their own copy.
 */
export function ImageField({ name, defaultValue, label, maxSide = 400 }: { name: string; defaultValue: string; label: string; maxSide?: number }) {
  const [value, setValue] = useState(defaultValue ?? "");
  const [msg, setMsg] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  async function pick(f: File | undefined) {
    setMsg(null);
    if (!f) return;
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return setMsg("Choose a PNG, JPG or WebP image.");
    if (f.size > 10_000_000) return setMsg("That image is over 10 MB.");
    const url = URL.createObjectURL(f);
    try {
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
      let out = c.toDataURL("image/png");
      if (out.length > MAX_IMAGE_CHARS) out = c.toDataURL("image/jpeg", 0.85);
      if (out.length > MAX_IMAGE_CHARS) return setMsg("That image is too detailed. Try a simpler or smaller one.");
      setValue(out);
      setMsg("Ready. Press Save settings to keep it.");
    } catch {
      setMsg("Couldn't read that image.");
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  return (
    <div>
      <input type="hidden" name={name} value={value} />
      <div className="flex items-center gap-3">
        <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50">
          {value ? <img src={value} alt={label} className="max-h-full max-w-full object-contain" /> : <span className="text-[11px] text-slate-400">None</span>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={() => file.current?.click()}>{value ? "Change" : "Upload"}</Button>
          {value && <Button type="button" variant="ghost" size="sm" onClick={() => { setValue(""); setMsg("Removed. Press Save settings to confirm."); }}>Remove</Button>}
        </div>
        <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" aria-label={`Upload ${label}`} onChange={(e) => pick(e.target.files?.[0])} />
      </div>
      {msg && <p className="mt-1 text-xs text-slate-600">{msg}</p>}
    </div>
  );
}
