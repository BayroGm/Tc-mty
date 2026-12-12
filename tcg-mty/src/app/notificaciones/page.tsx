import { Suspense } from "react";
import Link from "next/link";
import { Bell } from "lucide-react";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { EmptyState, PageHeader, PageSkeleton, Panel } from "@/components/ui";
import { MarkReadOnView } from "@/components/MarkReadOnView";

export default function NotificationsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Notifications />
    </Suspense>
  );
}

type Delivery = { status: string; detail?: string };

async function Notifications() {
  const user = await getCurrentUser();
  const items = await db.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 50 });
  const unread = items.filter((n) => !n.readAt).length;
  const fmt = new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Monterrey" });

  return (
    <div className="mx-auto max-w-2xl">
      {unread > 0 && <MarkReadOnView />}
      <PageHeader eyebrow={user.name ?? user.email ?? undefined} title="Notificaciones" description="Bandeja in-app. Los mismos eventos se envían por WhatsApp y Push cuando esos canales están configurados." />
      {items.length === 0 ? (
        <EmptyState icon={<Bell className="size-8" />} title="Sin notificaciones">
          Aquí verás ventas, depósitos, entregas, vencimientos y retiros.
        </EmptyState>
      ) : (
        <div className="space-y-2">
          {items.map((n) => {
            const deliveries = Object.entries((n.deliveries ?? {}) as Record<string, Delivery>).filter(([k]) => k !== "inApp");
            const body = (
              <Panel className={`p-4 transition ${n.href ? "hover:bg-panel-2" : ""} ${n.readAt ? "" : "border-gold/30"}`}>
                <div className="flex items-start gap-3">
                  <span className={`mt-1.5 size-2 shrink-0 rounded-full ${n.readAt ? "bg-white/15" : "bg-gold"}`} />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{n.title}</p>
                    <p className="mt-0.5 text-sm text-white/65">{n.body}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] text-white/40">
                      <span>{fmt.format(n.createdAt)}</span>
                      <span className="rounded bg-white/5 px-1.5 py-0.5 font-mono">{n.event}</span>
                      {deliveries.map(([channel, d]) => (
                        <span
                          key={channel}
                          title={d.detail}
                          className={`rounded px-1.5 py-0.5 ${d.status === "sent" ? "bg-emerald-400/10 text-emerald-300" : d.status === "failed" ? "bg-rose-400/10 text-rose-300" : "bg-white/5"}`}
                        >
                          {channel}: {d.status === "sent" ? "enviado" : d.status === "failed" ? "falló" : "omitido"}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              </Panel>
            );
            return n.href ? (
              <Link key={n.id} href={n.href} className="block">
                {body}
              </Link>
            ) : (
              <div key={n.id}>{body}</div>
            );
          })}
        </div>
      )}
    </div>
  );
}
