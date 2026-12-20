import { redirect } from "next/navigation";
import { Card } from "@/components/ui";
import { supabaseConfigured } from "@/lib/supabase/env";

export const metadata = { title: "Setup" };

export default function Setup() {
  if (supabaseConfigured()) redirect("/login");
  return (
    <div className="flex min-h-dvh items-center justify-center bg-slate-50 px-4 py-10">
      <Card className="max-w-xl p-6">
        <h1 className="text-lg font-semibold">Connect the database</h1>
        <p className="mt-2 text-sm text-slate-600">
          The app is running but isn&apos;t connected to Supabase yet. Add these two values as environment variables
          (in <code>.env.local</code> on your computer, or in your hosting dashboard), then restart:
        </p>
        <pre className="mt-3 overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100">
{`NEXT_PUBLIC_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...`}
        </pre>
        <p className="mt-3 text-sm text-slate-600">
          Both are in Supabase under Project Settings → API. The full steps are in <code>docs/SETUP.md</code>.
        </p>
      </Card>
    </div>
  );
}
