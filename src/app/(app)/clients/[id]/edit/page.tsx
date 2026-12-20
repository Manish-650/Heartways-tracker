import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { createClient } from "@/lib/supabase/server";
import type { Client } from "@/lib/types";
import { ClientForm } from "../../client-form";

export const metadata = { title: "Edit client" };

export default async function EditClient({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase.from("clients").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={`Edit ${data.company_name}`} />
      <ClientForm client={data as Client} />
    </div>
  );
}
