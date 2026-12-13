import { Suspense } from "react";
import Link from "next/link";
import { db } from "@/lib/db";
import { COUNTER_ROLES, requireRole } from "@/lib/session";
import { formatMXN } from "@/lib/config";
import { counterCodeKind, parseScannedCode } from "@/lib/codes";
import { PageHeader, PageSkeleton, Panel } from "@/components/ui";
import { CounterConsole } from "@/components/CounterConsole";
import { BountyCounter } from "@/components/BountyCounter";
import { TradeCounter } from "@/components/TradeCounter";
import { OrderStatusBadge } from "@/components/CardBadges";
import { AutoRefresh } from "@/components/AutoRefresh";

type Tab = "pedidos" | "bounties" | "intercambios";

export default function CounterPage(props: PageProps<"/mostrador">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Counter {...props} />
    </Suspense>
  );
}

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

async function Counter({ searchParams }: PageProps<"/mostrador">) {
  const [sp, user] = await Promise.all([searchParams, requireRole(COUNTER_ROLES)]);
  const initialCode = typeof sp.code === "string" ? parseScannedCode(sp.code) : "";
  const requested = typeof sp.tab === "string" ? sp.tab : "";
  const tab: Tab =
    requested === "bounties" || requested === "intercambios" || requested === "pedidos"
      ? requested
      : initialCode
        ? ({ ORDER: "pedidos", BOUNTY: "bounties", TRADE: "intercambios" } as const)[counterCodeKind(initialCode)]
        : "pedidos";
  const storeFilter = user.role === "STORE_STAFF" && user.storeId ? { storeId: user.storeId } : {};
  const todayStart = startOfToday();

  const [orderCount, bountyCount, tradeCount] = await Promise.all([
    db.order.count({ where: { ...storeFilter, channel: "ONLINE", status: { in: ["ESCROW_HELD", "READY_FOR_PICKUP"] } } }),
    db.bounty.count({ where: { ...storeFilter, status: { in: ["CLAIMED", "READY_FOR_PICKUP"] } } }),
    db.trade.count({ where: { ...storeFilter, status: { in: ["AWAITING_DEPOSITS", "READY_FOR_SWAP"] } } }),
  ]);

  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: "pedidos", label: "Pedidos", count: orderCount },
    { key: "bounties", label: "Bounties", count: bountyCount },
    { key: "intercambios", label: "Intercambios", count: tradeCount },
  ];

  return (
    <div>
      <AutoRefresh intervalMs={6000} />
      <PageHeader
        eyebrow={user.store ? `${user.store.name} · ${user.store.zone}` : "Super Admin · Todas las tiendas"}
        title="Mostrador"
        description="Escanea o escribe el código del usuario: depósito (DEP/BDP/TDP) o retiro con PIN (RET/BRT/TRT)."
      />
      <nav className="mb-5 flex gap-1 rounded-xl bg-white/[0.04] p-1" aria-label="Secciones del mostrador">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={`/mostrador?tab=${t.key}`}
            className={`flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition ${tab === t.key ? "bg-white text-ink" : "text-white/60 hover:text-white"}`}
          >
            {t.label}
            {t.count > 0 && <span className={`rounded-full px-1.5 text-[11px] tabular-nums ${tab === t.key ? "bg-ink/15" : "bg-gold/20 text-gold"}`}>{t.count}</span>}
          </Link>
        ))}
      </nav>
      {tab === "pedidos" && <OrdersTab storeFilter={storeFilter} todayStart={todayStart} initialCode={initialCode} showStore={user.role === "SUPER_ADMIN"} />}
      {tab === "bounties" && <BountiesTab storeFilter={storeFilter} todayStart={todayStart} initialCode={initialCode} showStore={user.role === "SUPER_ADMIN"} />}
      {tab === "intercambios" && <TradesTab storeFilter={storeFilter} todayStart={todayStart} initialCode={initialCode} showStore={user.role === "SUPER_ADMIN"} />}
    </div>
  );
}

type TabProps = { storeFilter: { storeId?: string }; todayStart: Date; initialCode: string; showStore: boolean };

async function OrdersTab({ storeFilter, todayStart, initialCode, showStore }: TabProps) {
  const pending = await db.order.findMany({
    where: {
      ...storeFilter,
      channel: "ONLINE",
      OR: [{ status: { in: ["ESCROW_HELD", "READY_FOR_PICKUP"] } }, { status: "COMPLETED", releaseReason: "AUTO_EXPIRY", pickedUpAt: null }],
    },
    include: { listing: { include: { catalog: true } }, buyer: true, seller: true, store: true },
    orderBy: { createdAt: "desc" },
  });
  const doneToday = await db.order.count({ where: { ...storeFilter, channel: "ONLINE", pickedUpAt: { gte: todayStart } } });
  return (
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
                  <QueueItem
                    key={o.id}
                    href={`/mostrador?tab=pedidos&code=${code}`}
                    title={o.listing.catalog.name}
                    amount={formatMXN(o.amountCents)}
                    status={o.status}
                    code={code ?? ""}
                    hint={`${o.status === "ESCROW_HELD" ? `Trae: ${o.seller.name}` : `Recoge: ${o.buyer.name}`}${showStore && o.store ? ` · ${o.store.name}` : ""}`}
                  />
                );
              })}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}

async function BountiesTab({ storeFilter, todayStart, initialCode, showStore }: TabProps) {
  const pending = await db.bounty.findMany({
    where: { ...storeFilter, OR: [{ status: { in: ["CLAIMED", "READY_FOR_PICKUP"] } }, { status: "COMPLETED", releaseReason: "AUTO_EXPIRY", pickedUpAt: null }] },
    include: { catalog: true, hunter: true, requester: true, store: true },
    orderBy: { updatedAt: "desc" },
  });
  const doneToday = await db.bounty.count({ where: { ...storeFilter, pickedUpAt: { gte: todayStart } } });
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
      <BountyCounter key={initialCode} initialCode={initialCode} />
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-2">
          <Stat label="Por recibir" value={pending.filter((b) => b.status === "CLAIMED").length} />
          <Stat label="Por entregar" value={pending.filter((b) => b.status !== "CLAIMED").length} />
          <Stat label="Hoy" value={doneToday} />
        </div>
        <Panel className="p-4">
          <p className="mb-3 text-xs font-semibold tracking-wider text-white/40 uppercase">Bounties en esta tienda</p>
          {pending.length === 0 ? (
            <p className="text-sm text-white/45">No hay bounties pendientes.</p>
          ) : (
            <ul className="space-y-2">
              {pending.map((b) => {
                const code = b.status === "CLAIMED" ? b.depositCode : b.pickupCode;
                return (
                  <QueueItem
                    key={b.id}
                    href={`/mostrador?tab=bounties&code=${code}`}
                    title={b.catalog.name}
                    amount={formatMXN(b.rewardCents)}
                    status={b.status}
                    code={code ?? ""}
                    hint={`${b.status === "CLAIMED" ? `Trae: ${b.hunter?.name ?? "cazador"} · ${b.minCondition}+` : `Recoge: ${b.requester.name}`}${showStore ? ` · ${b.store.name}` : ""}`}
                  />
                );
              })}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}

async function TradesTab({ storeFilter, todayStart, initialCode, showStore }: TabProps) {
  const pending = await db.trade.findMany({
    where: {
      ...storeFilter,
      OR: [
        { status: { in: ["AWAITING_DEPOSITS", "READY_FOR_SWAP"] } },
        { status: { in: ["COMPLETED", "FAILED"] }, OR: [{ initiatorPickupCode: { not: null }, initiatorPickedUpAt: null }, { counterpartyPickupCode: { not: null }, counterpartyPickedUpAt: null }] },
      ],
    },
    include: { initiator: true, counterparty: true, store: true, items: true },
    orderBy: { updatedAt: "desc" },
  });
  const doneToday = await db.trade.count({ where: { ...storeFilter, completedAt: { gte: todayStart } } });
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
      <TradeCounter key={initialCode} initialCode={initialCode} />
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-2">
          <Stat label="Lotes por recibir" value={pending.filter((t) => t.status === "AWAITING_DEPOSITS").reduce((s, t) => s + (t.initiatorDepositedAt ? 0 : 1) + (t.counterpartyDepositedAt ? 0 : 1), 0)} />
          <Stat label="Por entregar" value={pending.filter((t) => t.status !== "AWAITING_DEPOSITS").length} />
          <Stat label="Hoy" value={doneToday} />
        </div>
        <Panel className="p-4">
          <p className="mb-3 text-xs font-semibold tracking-wider text-white/40 uppercase">Intercambios en esta tienda</p>
          {pending.length === 0 ? (
            <p className="text-sm text-white/45">No hay intercambios pendientes.</p>
          ) : (
            <ul className="space-y-2">
              {pending.map((t) => {
                const initiatorItems = t.items.filter((i) => i.side === "INITIATOR").reduce((s, i) => s + i.quantity, 0);
                const counterpartyItems = t.items.filter((i) => i.side === "COUNTERPARTY").reduce((s, i) => s + i.quantity, 0);
                const hint =
                  t.status === "AWAITING_DEPOSITS"
                    ? `${t.initiator.name}: ${t.initiatorDepositedAt ? "✓" : "pendiente"} · ${t.counterparty.name}: ${t.counterpartyDepositedAt ? "✓" : "pendiente"}`
                    : t.status === "FAILED"
                      ? "Devolver lote al usuario cumplido"
                      : `Retiros: ${t.initiatorPickedUpAt ? "✓" : "…"} / ${t.counterpartyPickedUpAt ? "✓" : "…"}`;
                return (
                  <QueueItem
                    key={t.id}
                    href={`/mostrador?tab=intercambios&code=${t.code}`}
                    title={`${t.initiator.name} ↔ ${t.counterparty.name}`}
                    amount={`${initiatorItems} × ${counterpartyItems}`}
                    status={t.status}
                    code={t.code}
                    hint={`${hint}${showStore ? ` · ${t.store.name}` : ""}`}
                  />
                );
              })}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}

function QueueItem({ href, title, amount, status, code, hint }: { href: string; title: string; amount: string; status: string; code: string; hint: string }) {
  return (
    <li>
      <Link href={href} className="block rounded-xl border border-line bg-white/[0.02] p-3 transition hover:bg-white/[0.05]">
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-sm font-semibold">{title}</p>
          <span className="text-xs tabular-nums text-white/50">{amount}</span>
        </div>
        <div className="mt-1 flex items-center justify-between gap-2">
          <OrderStatusBadge status={status} />
          <span className="font-mono text-[11px] text-white/55">{code}</span>
        </div>
        <p className="mt-1 text-[11px] text-white/40">{hint}</p>
      </Link>
    </li>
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
