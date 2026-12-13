import { Suspense } from "react";
import Link from "next/link";
import { Coins, Landmark, Layers, Lock, PackageCheck, ShieldCheck, ShieldAlert } from "lucide-react";
import { db } from "@/lib/db";
import { ADMIN_ROLES, requireRole } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { GAME_LABEL, formatBps, formatMXN } from "@/lib/config";
import { maskClabe } from "@/lib/clabe";
import { Avatar, PageHeader, PageSkeleton, Panel } from "@/components/ui";
import { GameBadge, OrderStatusBadge } from "@/components/CardBadges";
import { AdminSettingsForm } from "@/components/AdminSettingsForm";
import { PayoutDecision } from "@/components/PayoutDecision";
import { CronRunner } from "@/components/CronRunner";

export default function AdminPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Admin />
    </Suspense>
  );
}

type IntegrityRow = { handle: string; balance: number; latest: number | null; total: number | null; entries: number };

async function Admin() {
  await requireRole(ADMIN_ROLES);

  const settings = await getSettings();
  const [disputes, payments, taxes] = await Promise.all([
    db.dispute.findMany({ where: { status: { in: ["OPEN", "UNDER_REVIEW"] } }, include: { payment: { include: { user: true } }, order: true }, orderBy: { createdAt: "desc" }, take: 10 }),
    db.payment.findMany({ include: { user: true }, orderBy: { createdAt: "desc" }, take: 8 }),
    db.order.aggregate({ _sum: { taxWithheldCents: true }, where: { status: "COMPLETED" } }),
  ]);
  const [completed, activeListings, escrow, fees, gmv, byChannel, stores, users, recent, payouts, payoutPending, cronRuns, byGame, integrity] = await Promise.all([
    db.order.count({ where: { status: "COMPLETED" } }),
    db.listing.aggregate({ _count: true, _sum: { quantity: true }, where: { status: "ACTIVE", quantity: { gt: 0 } } }),
    db.order.aggregate({ _sum: { amountCents: true }, _count: true, where: { status: { in: ["ESCROW_HELD", "READY_FOR_PICKUP"] } } }),
    db.order.aggregate({ _sum: { feeCents: true }, where: { status: "COMPLETED" } }),
    db.order.aggregate({ _sum: { amountCents: true }, where: { status: "COMPLETED" } }),
    db.order.groupBy({ by: ["channel"], _sum: { feeCents: true, amountCents: true }, _count: true, where: { status: "COMPLETED" } }),
    db.store.findMany({
      include: { orders: { select: { status: true, amountCents: true } }, _count: { select: { listings: { where: { status: "ACTIVE" } } } } },
      orderBy: { name: "asc" },
    }),
    db.user.findMany({ include: { wallet: true }, orderBy: { wallet: { balanceCents: "desc" } }, take: 8 }),
    db.order.findMany({ include: { listing: { include: { catalog: true } }, buyer: true, seller: true, store: true }, orderBy: { createdAt: "desc" }, take: 10 }),
    db.payoutRequest.findMany({ where: { status: "REQUESTED" }, include: { user: true }, orderBy: { createdAt: "asc" } }),
    db.payoutRequest.aggregate({ _sum: { amountCents: true }, where: { status: "REQUESTED" } }),
    db.cronRun.findMany({ orderBy: { startedAt: "desc" }, take: 5 }),
    db.listing.findMany({ where: { status: "ACTIVE", quantity: { gt: 0 } }, select: { catalog: { select: { game: true } }, pricingMode: true } }),
    db.$queryRaw<IntegrityRow[]>`
      SELECT u.handle AS handle,
             w.balance_cents AS balance,
             (SELECT t.balance_after_cents FROM transactions t WHERE t.wallet_id = w.id ORDER BY t.seq DESC LIMIT 1) AS latest,
             (SELECT SUM(t.amount_cents) FROM transactions t WHERE t.wallet_id = w.id) AS total,
             (SELECT COUNT(*) FROM transactions t WHERE t.wallet_id = w.id) AS entries
      FROM wallets w JOIN users u ON u.id = w.user_id`,
  ]);

  const online = byChannel.find((c) => c.channel === "ONLINE");
  const inPerson = byChannel.find((c) => c.channel === "IN_PERSON");
  const ledgerOk = integrity.every((r) => Number(r.balance) === Number(r.latest ?? 0) && Number(r.balance) === Number(r.total ?? 0));
  const ledgerEntries = integrity.reduce((s, r) => s + Number(r.entries), 0);
  const gameCounts = byGame.reduce<Record<string, { total: number; indexed: number }>>((acc, l) => {
    const g = (acc[l.catalog.game] ??= { total: 0, indexed: 0 });
    g.total++;
    if (l.pricingMode === "INDEXED_USD") g.indexed++;
    return acc;
  }, {});

  const kpis = [
    { label: "Pedidos concretados", value: String(completed), sub: `GMV ${formatMXN(gmv._sum.amountCents ?? 0)}`, icon: PackageCheck, tone: "text-emerald-300" },
    { label: "Publicaciones activas", value: String(activeListings._count), sub: `${activeListings._sum.quantity ?? 0} piezas en venta`, icon: Layers, tone: "text-sky-300" },
    { label: "Retenido en Escrow", value: formatMXN(escrow._sum.amountCents ?? 0), sub: `${escrow._count} pedidos abiertos`, icon: Lock, tone: "text-amber-300" },
    { label: "Ganado por comisiones", value: formatMXN(fees._sum.feeCents ?? 0), sub: `Retenciones fiscales: ${formatMXN(taxes._sum.taxWithheldCents ?? 0)}`, icon: Coins, tone: "text-gold" },
  ];
  const fmt = new Intl.DateTimeFormat("es-MX", { dateStyle: "short", timeStyle: "short", timeZone: "America/Monterrey" });

  return (
    <div>
      <PageHeader eyebrow="Super Admin" title="Panel de control" description="Métricas calculadas en vivo desde PostgreSQL." />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map(({ label, value, sub, icon: Icon, tone }) => (
          <Panel key={label} className="p-4">
            <div className="flex items-center justify-between">
              <p className="text-xs text-white/50">{label}</p>
              <Icon className={`size-4 ${tone}`} />
            </div>
            <p className="mt-2 text-2xl font-bold tracking-tight tabular-nums sm:text-3xl">{value}</p>
            <p className="mt-0.5 text-[11px] text-white/40">{sub}</p>
          </Panel>
        ))}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Panel className="p-4 lg:col-span-2">
          <p className="mb-3 text-xs font-semibold tracking-wider text-white/40 uppercase">Configuración del sistema</p>
          <AdminSettingsForm
            settings={{
              usdToMxnRate: settings.usdToMxnRate,
              escrowFeeBps: settings.escrowFeeBps,
              qrFeeBps: settings.qrFeeBps,
              isrWithholdingBps: settings.isrWithholdingBps,
              isrWithholdingNoRfcBps: settings.isrWithholdingNoRfcBps,
              ivaWithholdingBps: settings.ivaWithholdingBps,
              checkoutTtlMinutes: settings.checkoutTtlMinutes,
              minTopUpPesos: settings.minTopUpCents / 100,
              depositDeadlineHours: settings.depositDeadlineHours,
              pickupWindowHours: settings.pickupWindowHours,
              qrCheckoutTtlMinutes: settings.qrCheckoutTtlMinutes,
              minPayoutPesos: settings.minPayoutCents / 100,
              tradeFeePesos: settings.tradeFeeCents / 100,
            }}
            updatedAt={fmt.format(settings.updatedAt)}
          />
        </Panel>

        <div className="space-y-4">
          <Panel className="p-4">
            <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold tracking-wider text-white/40 uppercase">
              {ledgerOk ? <ShieldCheck className="size-3.5 text-emerald-300" /> : <ShieldAlert className="size-3.5 text-rose-300" />} Integridad del ledger
            </p>
            <p className={`text-sm font-semibold ${ledgerOk ? "text-emerald-300" : "text-rose-300"}`}>
              {ledgerOk ? "Cuadra: saldo = último balance_after = Σ montos" : "Descuadre detectado"}
            </p>
            <p className="mt-1 text-[11px] text-white/45">{ledgerEntries} asientos inmutables (UPDATE/DELETE bloqueados por triggers de PostgreSQL).</p>
            <ul className="mt-3 space-y-1.5">
              {users.map((u) => (
                <li key={u.id} className="flex items-center gap-2 text-sm">
                  <Avatar name={u.name ?? u.email ?? "?"} color={u.avatarColor} size={22} />
                  <span className="min-w-0 flex-1 truncate">{u.name ?? u.email}</span>
                  <span className="text-white/70 tabular-nums">{formatMXN(u.wallet?.balanceCents ?? 0)}</span>
                </li>
              ))}
            </ul>
          </Panel>
          <Panel className="p-4">
            <p className="mb-2 text-xs font-semibold tracking-wider text-white/40 uppercase">Catálogo activo por juego</p>
            <ul className="space-y-1.5 text-sm">
              {Object.entries(gameCounts).map(([game, c]) => (
                <li key={game} className="flex items-center justify-between gap-2">
                  <GameBadge game={game} />
                  <span className="text-white/60 tabular-nums">
                    {c.total} publ. · {c.indexed} indexadas USD
                  </span>
                </li>
              ))}
            </ul>
            {Object.keys(gameCounts).length === 0 && <p className="text-sm text-white/45">Sin publicaciones activas.</p>}
            <p className="mt-2 text-[10px] text-white/35">Juegos soportados: {Object.values(GAME_LABEL).join(" · ")}</p>
          </Panel>
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel className="p-4">
          <p className="mb-3 flex items-center justify-between text-xs font-semibold tracking-wider text-white/40 uppercase">
            <span className="flex items-center gap-1.5">
              <Landmark className="size-3.5" /> Solicitudes de retiro (CLABE)
            </span>
            <span className="tracking-normal normal-case">{formatMXN(payoutPending._sum.amountCents ?? 0)} pendientes</span>
          </p>
          {payouts.length === 0 ? (
            <p className="text-sm text-white/45">No hay retiros pendientes.</p>
          ) : (
            <ul className="space-y-3">
              {payouts.map((p) => (
                <li key={p.id} className="rounded-xl border border-line bg-white/[0.02] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{p.user.name ?? p.user.email}</span>
                    <span className="font-bold tabular-nums">{formatMXN(p.amountCents)}</span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-white/50">
                    {p.bankName} · {maskClabe(p.clabe)} · Titular: {p.accountHolder} · {fmt.format(p.createdAt)}
                  </p>
                  <PayoutDecision payoutId={p.id} />
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel className="p-4">
          <p className="mb-3 text-xs font-semibold tracking-wider text-white/40 uppercase">Cron · /api/cron/cleanup</p>
          <CronRunner depositHours={settings.depositDeadlineHours} pickupHours={settings.pickupWindowHours} />
          {cronRuns.length > 0 && (
            <ul className="mt-4 space-y-1.5 border-t border-line pt-3 text-[11px]">
              {cronRuns.map((r) => {
                const s = (r.summary ?? {}) as { expiredOrders?: string[]; autoReleasedOrders?: string[]; expiredCheckouts?: string[]; errors?: string[] };
                return (
                  <li key={r.id} className="flex flex-wrap justify-between gap-2 text-white/55">
                    <span>
                      {fmt.format(r.startedAt)} · {r.trigger === "cron" ? "HTTP" : "manual"}
                    </span>
                    <span className={r.error || s.errors?.length ? "text-rose-300" : ""}>
                      {r.error
                        ? r.error
                        : `${s.expiredOrders?.length ?? 0} expiradas · ${s.autoReleasedOrders?.length ?? 0} liberadas · ${s.expiredCheckouts?.length ?? 0} QR`}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Panel className="p-4 lg:col-span-2">
          <p className="mb-3 text-xs font-semibold tracking-wider text-white/40 uppercase">Tiendas afiliadas</p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-sm">
              <thead className="text-left text-xs text-white/40">
                <tr>
                  <th className="pb-2 font-medium">Tienda</th>
                  <th className="pb-2 text-right font-medium">Publicaciones</th>
                  <th className="pb-2 text-right font-medium">En tránsito</th>
                  <th className="pb-2 text-right font-medium">Entregados</th>
                  <th className="pb-2 text-right font-medium">Volumen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {stores.map((s) => {
                  const open = s.orders.filter((o) => o.status === "ESCROW_HELD" || o.status === "READY_FOR_PICKUP").length;
                  const done = s.orders.filter((o) => o.status === "COMPLETED");
                  return (
                    <tr key={s.id}>
                      <td className="py-2.5">
                        <span className="mr-2 inline-block size-2 rounded-full" style={{ background: s.accent }} />
                        <span className="font-medium">{s.name}</span> <span className="text-xs text-white/40">{s.zone}</span>
                      </td>
                      <td className="text-right tabular-nums">{s._count.listings}</td>
                      <td className="text-right tabular-nums">{open}</td>
                      <td className="text-right tabular-nums">{done.length}</td>
                      <td className="text-right tabular-nums">{formatMXN(done.reduce((a, o) => a + o.amountCents, 0))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel className="p-4">
          <p className="mb-3 text-xs font-semibold tracking-wider text-white/40 uppercase">Comisiones por canal</p>
          <div className="space-y-3 text-sm">
            <ChannelRow label={`Escrow en tienda (${formatBps(settings.escrowFeeBps)})`} count={online?._count ?? 0} fee={online?._sum.feeCents ?? 0} total={fees._sum.feeCents ?? 0} color="bg-gold" />
            <ChannelRow label={`QR en mesa (${formatBps(settings.qrFeeBps)})`} count={inPerson?._count ?? 0} fee={inPerson?._sum.feeCents ?? 0} total={fees._sum.feeCents ?? 0} color="bg-mana" />
          </div>
        </Panel>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel className="p-4">
          <p className="mb-3 flex items-center justify-between text-xs font-semibold tracking-wider text-white/40 uppercase">
            Disputas abiertas
            <span className="flex gap-3 tracking-normal normal-case">
              <Link href="/admin/disputes" className="text-gold hover:underline">
                Consola de disputas
              </Link>
              <a href="/api/admin/export-csv" className="text-gold hover:underline">
                Exportar CSV contable
              </a>
            </span>
          </p>
          {disputes.length === 0 ? (
            <p className="text-sm text-white/45">Sin disputas abiertas.</p>
          ) : (
            <ul className="space-y-3">
              {disputes.map((d) => (
                <li key={d.id} className="rounded-xl border border-line bg-white/[0.02] p-3 text-sm">
                  <p className="text-white/80">{d.reason}</p>
                  <p className="mt-0.5 text-[11px] text-white/45">
                    {d.payment ? `Pago ${d.payment.externalPaymentId ?? d.payment.id} · ${d.payment.user.email ?? ""}` : d.order ? `Pedido ${d.order.code}` : ""} · {fmt.format(d.createdAt)}
                  </p>
                  <Link href={`/admin/disputes#${d.id}`} className="mt-2 inline-block text-xs text-gold hover:underline">
                    Resolver en consola →
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel className="p-4">
          <p className="mb-3 text-xs font-semibold tracking-wider text-white/40 uppercase">Pagos Mercado Pago recientes</p>
          {payments.length === 0 ? (
            <p className="text-sm text-white/45">Sin pagos todavía.</p>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {payments.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2 py-2">
                  <span className="min-w-0">
                    <span className="block truncate">{p.user.email}</span>
                    <span className="block text-[11px] text-white/45">
                      {p.purpose === "TOP_UP" ? "Recarga" : "Compra"} · {p.paymentMethod ?? "—"} · MP {p.externalPaymentId ?? "—"}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="block font-semibold tabular-nums">{formatMXN(p.amountCents)}</span>
                    <span className="block text-[10px] text-white/50">{p.status}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <Panel className="mt-4 p-4">
        <p className="mb-3 text-xs font-semibold tracking-wider text-white/40 uppercase">Pedidos recientes</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="text-left text-xs text-white/40">
              <tr>
                <th className="pb-2 font-medium">Pedido</th>
                <th className="pb-2 font-medium">Carta</th>
                <th className="pb-2 font-medium">Vendedor → Comprador</th>
                <th className="pb-2 font-medium">Estado</th>
                <th className="pb-2 text-right font-medium">Monto</th>
                <th className="pb-2 text-right font-medium">Comisión</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {recent.map((o) => (
                <tr key={o.id}>
                  <td className="py-2.5">
                    <Link href={`/pedidos/${o.id}`} className="font-mono text-xs text-gold hover:underline">
                      {o.code}
                    </Link>
                    <p className="text-[11px] text-white/40">{o.channel === "IN_PERSON" ? "Mesa" : o.store?.name}</p>
                  </td>
                  <td className="max-w-[200px]">
                    <p className="truncate">{o.listing.catalog.name}</p>
                    <GameBadge game={o.listing.catalog.game} />
                  </td>
                  <td className="text-white/70">
                    {o.seller.handle ?? o.seller.name} → {o.buyer.handle ?? o.buyer.name}
                  </td>
                  <td>
                    <OrderStatusBadge status={o.status} />
                    {o.releaseReason === "AUTO_EXPIRY" && <p className="text-[10px] text-sky-300">auto-liberado</p>}
                  </td>
                  <td className="text-right tabular-nums">{formatMXN(o.amountCents)}</td>
                  <td className="text-right text-white/60 tabular-nums">{formatMXN(o.feeCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

function ChannelRow({ label, count, fee, total, color }: { label: string; count: number; fee: number; total: number; color: string }) {
  const pct = total > 0 ? Math.round((fee / total) * 100) : 0;
  return (
    <div>
      <div className="flex justify-between">
        <span className="text-white/70">{label}</span>
        <span className="font-semibold tabular-nums">{formatMXN(fee)}</span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-1 text-[11px] text-white/40">{count} pedidos completados</p>
    </div>
  );
}
