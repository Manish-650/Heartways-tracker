"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { LogOut, Menu, Plus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { MOBILE_PRIMARY, NAV } from "./nav";

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(href + "/");
}

export function AppShell({ children, userName, isOwner }: { children: React.ReactNode; userName: string; isOwner: boolean }) {
  const pathname = usePathname();
  const [moreOpen, setMoreOpen] = useState(false);
  const items = NAV.filter((n) => !("ownerOnly" in n && n.ownerOnly) || isOwner);

  return (
    <div className="min-h-dvh lg:pl-64">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col bg-navy-900 text-slate-200 lg:flex">
        <div className="flex h-16 items-center gap-3 px-5">
          <img src="/icons/icon-192.png" alt="" className="h-8 w-8 rounded-lg" />
          <div className="leading-tight">
            <p className="text-sm font-semibold text-white">Heartways</p>
            <p className="text-[11px] text-slate-400">Business Tracker</p>
          </div>
        </div>
        <div className="px-3 pb-3">
          <Link
            href="/orders/new"
            className="flex h-10 items-center justify-center gap-2 rounded-lg bg-emerald-600 text-sm font-medium text-white hover:bg-emerald-500"
          >
            <Plus className="h-4 w-4" /> New order
          </Link>
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 pb-4">
          {items.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
                isActive(pathname, href) ? "bg-navy-700 text-white" : "text-slate-300 hover:bg-navy-800 hover:text-white",
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {label}
            </Link>
          ))}
        </nav>
        <div className="border-t border-navy-800 px-4 py-3">
          <p className="truncate text-xs text-slate-400">{userName}</p>
          <form action="/auth/signout" method="post">
            <button className="mt-1 flex items-center gap-2 text-xs text-slate-300 hover:text-white">
              <LogOut className="h-3.5 w-3.5" /> Sign out
            </button>
          </form>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur lg:hidden">
        <Link href="/dashboard" className="flex items-center gap-2">
          <img src="/icons/icon-192.png" alt="" className="h-7 w-7 rounded-md" />
          <span className="text-sm font-semibold text-navy-900">Heartways</span>
        </Link>
        <Link href="/orders/new" className="flex h-9 items-center gap-1 rounded-lg bg-emerald-600 px-3 text-sm font-medium text-white">
          <Plus className="h-4 w-4" /> Order
        </Link>
      </header>

      <main className="mx-auto max-w-7xl px-4 pb-28 pt-5 sm:px-6 lg:px-8 lg:pb-10 lg:pt-8">{children}</main>

      {/* Mobile bottom nav */}
      <nav className="pb-safe fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-slate-200 bg-white lg:hidden">
        {MOBILE_PRIMARY.map((href) => {
          const item = NAV.find((n) => n.href === href)!;
          const Icon = item.icon;
          return (
            <Link
              key={href}
              href={href}
              className={cn("flex flex-col items-center gap-0.5 pt-2 text-[11px]", isActive(pathname, href) ? "text-navy-900 font-medium" : "text-slate-500")}
            >
              <Icon className="h-5 w-5" />
              {item.label.replace("Client ", "").replace("Sales & ", "")}
            </Link>
          );
        })}
        <button onClick={() => setMoreOpen(true)} className="flex flex-col items-center gap-0.5 pt-2 text-[11px] text-slate-500">
          <Menu className="h-5 w-5" /> More
        </button>
      </nav>

      {/* Mobile "More" sheet */}
      {moreOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setMoreOpen(false)} />
          <div className="pb-safe absolute inset-x-0 bottom-0 rounded-t-2xl bg-white p-4 shadow-xl">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-sm font-semibold">Menu</p>
              <button onClick={() => setMoreOpen(false)} aria-label="Close" className="rounded-lg p-2 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {items.map(({ href, label, icon: Icon }) => (
                <Link
                  key={href}
                  href={href}
                  onClick={() => setMoreOpen(false)}
                  className={cn(
                    "flex flex-col items-center gap-1.5 rounded-xl border px-2 py-3 text-center text-xs",
                    isActive(pathname, href) ? "border-navy-200 bg-navy-50 text-navy-900" : "border-slate-200 text-slate-700",
                  )}
                >
                  <Icon className="h-5 w-5" />
                  {label}
                </Link>
              ))}
            </div>
            <form action="/auth/signout" method="post" className="mt-3">
              <button className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 py-2.5 text-sm text-slate-700">
                <LogOut className="h-4 w-4" /> Sign out ({userName})
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
