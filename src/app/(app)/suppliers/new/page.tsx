import { PageHeader } from "@/components/ui";
import { SupplierForm } from "../supplier-form";

export const metadata = { title: "New supplier" };

export default function NewSupplier() {
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="New supplier" description="You can also type any supplier name directly when recording a purchase." />
      <SupplierForm />
    </div>
  );
}
