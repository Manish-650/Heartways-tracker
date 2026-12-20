import { AppShell } from "@/components/layout/app-shell";
import { requireMember } from "@/lib/auth";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const profile = await requireMember();
  return (
    <AppShell userName={profile.full_name || profile.email || "User"} isOwner={profile.role === "owner"}>
      {children}
    </AppShell>
  );
}
