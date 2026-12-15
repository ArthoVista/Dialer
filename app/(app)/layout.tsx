import { AppShell } from "@/components/layout/app-shell";
import { requireUser } from "@/lib/auth/session";
import { getOrCreatePresence } from "@/lib/services/presence";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireUser();
  const presence = await getOrCreatePresence(user.id);

  return (
    <AppShell user={user} presenceStatus={presence.status}>
      {children}
    </AppShell>
  );
}
