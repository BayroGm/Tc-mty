import { Suspense } from "react";
import Link from "next/link";
import { ScanLine } from "lucide-react";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { formatMXN } from "@/lib/config";
import { EmptyState, PageHeader, PageSkeleton, Panel } from "@/components/ui";
import { CounterConsole } from "@/components/CounterConsole";
import { SwitchToButton } from "@/components/SwitchToButton";
import { OrderStatusBadge } from "@/components/CardBadges";
import { AutoRefresh } from "@/components/AutoRefresh";

export default function CounterPage(props: PageProps<"/mostrador">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Counter {...props} />
    </Suspense>
  );
}

async function Counter({ searchParams }: PageProps<"/mostrador">) {
  const [sp, user] = await Promise.all([searchParams, getCurrentUser()]);
  const allowed = user.role === "STORE_STAFF" || user.role === "SUPER_ADMIN";

  if (!allowed) {
    return (
      <div>
        <PageHeader eyebrow="Modo Mostrador" title="Mostrador de tienda" />
        <EmptyState icon={<ScanLine className="size-8" />} title="Solo para staff de tienda afiliada">
          <p className="mb-4">Estás como {user.name}. Cambia al staff de Goblin Depot para escanear códigos.</p>
          <SwitchToButton handle="staff-goblin" label="Entrar como Staff Goblin Depot" />
        </EmptyState>
      </div>
    );
  }

  const storeFilter = user.role === "STORE_STAFF" && user.storeId ? { storeId: user.storeId } : {};
  const pending = await db.order.findMany({
    where: {
      ...storeFilter,
      channel: "ONLINE",
      OR: [{ status: { in: ["ESCROW_HELD", "READY_FOR_PICKUP"] } }, { status: "COMPLETED", releaseReason: "AUTO_EXPIRY", pickedUpAt: null }],
    },
    include: { listing: { include: { catalog: true } }, buyer: true, seller: true, store: true },
    orderBy: { createdAt: "desc" },
  });
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const doneToday = await db.order.count({ where: { ...storeFilter, channel: "ONLINE", pickedUpAt: { gte: todayStart } } });

  const initialCode = typeof sp.code === "string" ? sp.code : "";

  return (
    <div>
      <AutoRefresh intervalMs={6000} />
      <PageHeader
        eyebrow={user.store ? `${user.store.name} · ${user.store.zone}` : "Super Admin · Todas las tiendas"}
        title="Mostrador"
        description="Escanea o escribe el código del vendedor (depósito) o del comprador (retiro + PIN)."
      />
      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <CounterConsole key={initialCode} initialCode={initialCode} />

        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2">
            <Stat label="Por recibir" value={pending.filter((p) => p.status === "ESCROW_HELD").length} />
            <Stat label="Por entregar" value={pending.filter((p) => p.status !== "ESCROW_HELD").length} />
            <Stat label="Hoy" value={doneToday} />
          </div>
          <Panel className="p-4">
            <p className="mb-3 text-xs font-semibold tracking-wider text-white/40 uppercase">Pedidos activos en tienda</p>
            {pending.length === 0 ? (
              <p className="text-sm text-white/45">No hay pedidos pendientes.</p>
            ) : (
              <ul className="space-y-2">
                {pending.map((o) => {
                  const code = o.status === "ESCROW_HELD" ? o.depositCode : o.pickupCode;
                  return (
                    <li key={o.id}>
                      <Link href={`/mostrador?code=${code}`} className="block rounded-xl border border-line bg-white/[0.02] p-3 transition hover:bg-white/[0.05]">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-sm font-semibold">{o.listing.catalog.name}</p>
                          <span className="text-xs tabular-nums text-white/50">{formatMXN(o.amountCents)}</span>
                        </div>
                        <div className="mt-1 flex items-center justify-between gap-2">
                          <OrderStatusBadge status={o.status} />
                          <span className="font-mono text-[11px] text-white/55">{code}</span>
                        </div>
                        <p className="mt-1 text-[11px] text-white/40">
                          {o.status === "ESCROW_HELD" ? `Trae: ${o.seller.name}` : `Recoge: ${o.buyer.name}`}
                          {user.role === "SUPER_ADMIN" && o.store ? ` · ${o.store.name}` : ""}
                        </p>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <Panel className="p-3 text-center">
      <p className="text-2xl font-bold tabular-nums">{value}</p>
      <p className="text-[11px] text-white/45">{label}</p>
    </Panel>
  );
}
