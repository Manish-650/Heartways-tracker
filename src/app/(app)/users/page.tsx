import { Alert, Card, CardBody, PageHeader, Table, Th } from "@/components/ui";
import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/lib/types";
import { MemberRow } from "./member-row";

export const metadata = { title: "User management" };

export default async function UsersPage() {
  const me = await requireOwner();
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("*").order("created_at");
  const people = (data ?? []) as Profile[];
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="User management" description="Staff can manage clients, orders, purchases and logistics. Tick “Invoices & payments” to let them handle money too." />
      <div className="mb-4">
        <Alert tone="blue">
          To add someone: ask them to open the app and choose “Create an account” on the sign-in page. Their account appears here as Locked until you tick Active.
        </Alert>
      </div>
      <Card>
        <Table>
          <thead><tr><Th>Person</Th><Th>Role</Th><Th>Access</Th><Th>Finance</Th></tr></thead>
          <tbody>{people.map((p) => <MemberRow key={p.id} p={p} isMe={p.id === me.id} />)}</tbody>
        </Table>
        {people.length === 1 && <CardBody className="text-sm text-slate-500">Only you so far.</CardBody>}
      </Card>
    </div>
  );
}
