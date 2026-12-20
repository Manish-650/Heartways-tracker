import { Alert, PageHeader } from "@/components/ui";
import { getSettings } from "@/lib/data/settings";
import { createClient } from "@/lib/supabase/server";
import { todayISO } from "@/lib/utils";
import { OrderForm } from "../order-form";

export const metadata = { title: "New order" };

export default async function NewOrder({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const { client } = await searchParams;
  const supabase = await createClient();
  const [settings, { data: clients }] = await Promise.all([
    getSettings(supabase),
    supabase.from("clients").select("id, company_name, state_code, invoice_series").is("archived_at", null).order("company_name"),
  ]);
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="New order" description="Add every product the client asked for. You can record purchases against each one afterwards." />
      {!settings.state_code && (
        <div className="mb-4">
          <Alert>Your company&apos;s state code isn&apos;t set in Settings, so IGST is assumed.</Alert>
        </div>
      )}
      <OrderForm clients={clients ?? []} companyStateCode={settings.state_code} defaultGstRate={settings.default_gst_rate} defaultClientId={client} today={todayISO()} />
    </div>
  );
}
