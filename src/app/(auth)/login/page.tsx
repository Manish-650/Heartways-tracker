import { Card } from "@/components/ui";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return (
    <div className="flex min-h-dvh items-center justify-center bg-navy-900 px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <img src="/icons/icon-192.png" alt="" className="h-14 w-14 rounded-2xl" />
          <h1 className="mt-3 text-lg font-semibold text-white">Heartways Business Tracker</h1>
          <p className="text-sm text-slate-400">Heartways Innovations LLP</p>
        </div>
        <Card className="p-6">
          <LoginForm next={next} />
        </Card>
      </div>
    </div>
  );
}
