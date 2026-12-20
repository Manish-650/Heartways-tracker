import { PageHeader } from "@/components/ui";
import { loadCandidates } from "@/lib/data/shipments";
import { createClient } from "@/lib/supabase/server";
import { todayISO } from "@/lib/utils";
import { ShipmentForm } from "../shipment-form";

export const metadata = { title: "New shipment" };

export default async function NewShipment() {
  const supabase = await createClient();
  const candidates = await loadCandidates(supabase);
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="New shipment" description="The shipment number is assigned when you save." />
      <ShipmentForm candidates={candidates} today={todayISO()} />
    </div>
  );
}
