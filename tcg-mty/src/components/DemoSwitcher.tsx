import { getCurrentUser, getDemoUsers } from "@/lib/session";
import { db } from "@/lib/db";
import { formatMXN } from "@/lib/config";
import { DemoSwitcherClient } from "@/components/DemoSwitcherClient";

export async function DemoSwitcher() {
  const current = await getCurrentUser();
  const [users, unread] = await Promise.all([getDemoUsers(), db.notification.count({ where: { userId: current.id, readAt: null } })]);
  return (
    <DemoSwitcherClient
      currentHandle={current.handle}
      balance={formatMXN(current.wallet?.balanceCents ?? 0)}
      unread={unread}
      users={users.map((u) => ({ handle: u.handle, name: u.name, role: u.role, avatarColor: u.avatarColor }))}
    />
  );
}
