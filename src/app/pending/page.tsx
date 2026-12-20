import { Card } from "@/components/ui";

export const metadata = { title: "Waiting for approval" };

export default function Pending() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-slate-50 px-4">
      <Card className="max-w-md p-6 text-center">
        <h1 className="text-lg font-semibold">Waiting for approval</h1>
        <p className="mt-2 text-sm text-slate-600">
          Your account exists but the owner hasn&apos;t switched it on yet. Ask them to approve you in User Management.
        </p>
        <form action="/auth/signout" method="post" className="mt-4">
          <button className="text-sm font-medium text-navy-700 underline">Sign out</button>
        </form>
      </Card>
    </div>
  );
}
