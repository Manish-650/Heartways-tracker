import { PageHeader } from "@/components/ui";
import { ClientForm } from "../client-form";

export const metadata = { title: "New client" };

export default function NewClient() {
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="New client" />
      <ClientForm />
    </div>
  );
}
