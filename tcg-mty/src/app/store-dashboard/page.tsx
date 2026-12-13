import { Suspense } from "react";
import Link from "next/link";
import { Boxes, PackageCheck, ScanLine, Sparkles, Store, Wallet } from "lucide-react";
import { db } from "@/lib/db";
import { COUNTER_ROLES, requireRole } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { ensureStoreAccount, resolveManagedStore } from "@/lib/stores";
import { maskClabe } from "@/lib/clabe";
import { TAX_REGIMES } from "@/lib/tax";
import { formatMXN } from "@/lib/config";
import { PageHeader, PageSkeleton, Panel, btn, input } from "@/components/ui";
import { StatusBadge } from "@/components/CardBadges";
import { StoreBankForm, StoreCsvImporter, StoreFiscalForm, StoreInventoryRow, StorePayoutForm } from "@/components/StorePortal";

export default function StoreDashboardPage(props: PageProps<"/store-dashboard">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <StoreDashboard {...props} />
    </Suspense>
  );
}

async function StoreDashboard({ searchParams }: PageProps<"/store-dashboard">) {
  const [sp, user, settings] = await Promise.all([searchParams, requireRole(COUNTER_ROLES), getSettings()]);
  const slugParam = typeof sp.store === "string" ? sp.store : null;
  const store = await resolveManagedStore(user, slugParam);
  const account = await ensureStoreAccount(store.id);
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const since = daysAgo(30);

  const [stores, inventory, inventoryAgg, readyOrders, sales, banks, payouts] = await Promise.all([
    user.role === "SUPER_ADMIN" ? db.store.findMany({ where: { active: true }, orderBy: { name: "asc" } }) : Promise.resolve([]),
    db.listing.findMany({
      where: { officialStoreId: store.id, sellerId: account.id, ...(q ? { catalog: { name: { contains: q, mode: "insensitive" } } } : {}) },
      include: { catalog: true },
      orderBy: [{ status: "asc" }, { catalog: { name: "asc" } }],
      take: 150,
    }),
    db.listing.aggregate({ _count: true, _sum: { quantity: true }, where: { officialStoreId: store.id, status: "ACTIVE" } }),
    db.order.findMany({
      where: { storeId: store.id, OR: [{ status: "READY_FOR_PICKUP" }, { status: "ESCROW_HELD" }] },
      include: { listing: { include: { catalog: true } }, buyer: true },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    db.order.aggregate({ _sum: { amountCents: true, feeCents: true }, _count: true, where: { sellerId: account.id, status: "COMPLETED", completedAt: { gte: since } } }),
    db.bankAccount.findMany({ where: { userId: account.id, deletedAt: null }, orderBy: { createdAt: "asc" } }),
    db.payoutRequest.findMany({ where: { userId: account.id }, orderBy: { createdAt: "desc" }, take: 5 }),
  ]);
  const slug = user.role === "SUPER_ADMIN" ? store.slug : null;
  const fmt = new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeZone: "America/Monterrey" });

  return (
    <div>
      <PageHeader
        eyebrow="Portal de tienda oficial"
        title={store.name}
        description={`${store.address} · ${store.hours}. El inventario de la tienda se vende con entrega inmediata: los pedidos nacen "Listos para recoger".`}
        action={
          <div className="flex flex-wrap gap-2">
            <Link href={slug ? `/store-dashboard/loot?store=${slug}` : "/store-dashboard/loot"} className={btn.primary}>
              <Sparkles className="size-4" /> Hora de Loot
            </Link>
            <Link href="/subastas/nueva" className={btn.secondary}>
              Subastar inventario
            </Link>
          </div>
        }
      />

      {stores.length > 0 && (
        <div className="scrollbar-none mb-5 flex gap-2 overflow-x-auto">
          {stores.map((s) => (
            <Link key={s.id} href={`/store-dashboard?store=${s.slug}`} className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold ${s.id === store.id ? "border-gold/60 bg-gold/15 text-gold" : "border-line text-white/60"}`}>
              {s.name}
            </Link>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi icon={<Wallet className="size-4 text-gold" />} label="Saldo de la tienda" value={formatMXN(account.wallet?.balanceCents ?? 0)} />
        <Kpi icon={<Boxes className="size-4 text-sky-300" />} label="Inventario activo" value={`${inventoryAgg._count} publ.`} sub={`${inventoryAgg._sum.quantity ?? 0} piezas`} />
        <Kpi icon={<PackageCheck className="size-4 text-emerald-300" />} label="Ventas 30 días" value={formatMXN(sales._sum.amountCents ?? 0)} sub={`${sales._count} pedidos · comisión ${formatMXN(sales._sum.feeCents ?? 0)}`} />
        <Kpi icon={<ScanLine className="size-4 text-amber-300" />} label="Pedidos en mostrador" value={String(readyOrders.length)} sub="por recibir o entregar" />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-5">
          <Panel className="p-4">
            <StoreCsvImporter storeSlug={slug} />
          </Panel>

          <Panel className="p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-white/40 uppercase">
                <Store className="size-3.5" /> Inventario oficial ({inventory.length}
                {inventory.length === 150 ? "+" : ""})
              </p>
              <form className="w-56">
                {slug && <input type="hidden" name="store" value={slug} />}
                <input name="q" defaultValue={q} placeholder="Buscar carta…" className={`${input} py-1.5 text-xs`} />
              </form>
            </div>
            {inventory.length === 0 ? (
              <p className="text-sm text-white/45">Aún no hay inventario. Importa un CSV para publicarlo.</p>
            ) : (
              <div className="divide-y divide-line">
                {inventory.map((l) => (
                  <StoreInventoryRow
                    key={l.id}
                    storeSlug={slug}
                    listing={{
                      id: l.id,
                      name: l.catalog.name,
                      setCode: l.catalog.setCode,
                      imageUrl: l.catalog.imageUrl,
                      condition: l.condition,
                      language: l.language,
                      finish: l.finish,
                      quantity: l.quantity,
                      priceCents: l.priceCents,
                      indexed: l.pricingMode === "INDEXED_USD",
                      status: l.status,
                    }}
                  />
                ))}
              </div>
            )}
          </Panel>
        </div>

        <div className="space-y-5">
          <Panel className="p-4">
            <p className="mb-3 text-xs font-semibold tracking-wider text-white/40 uppercase">Mostrador</p>
            {readyOrders.length === 0 ? (
              <p className="text-sm text-white/45">Sin pedidos pendientes.</p>
            ) : (
              <ul className="space-y-2">
                {readyOrders.map((o) => {
                  const code = o.status === "ESCROW_HELD" ? o.depositCode : o.pickupCode;
                  return (
                    <li key={o.id}>
                      <Link href={`/mostrador?code=${code}`} className="block rounded-xl border border-line p-2.5 text-sm hover:bg-white/[0.04]">
                        <span className="flex justify-between gap-2">
                          <span className="truncate font-medium">
                            {o.quantity}× {o.listing.catalog.name}
                          </span>
                          <StatusBadge status={o.status} />
                        </span>
                        <span className="text-[11px] text-white/45">
                          {o.code} · {o.buyer.name ?? o.buyer.email} · {o.listing.officialStoreId ? "inventario de tienda" : "vendedor P2P"}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          <Panel className="p-4">
            <p className="mb-3 text-xs font-semibold tracking-wider text-white/40 uppercase">Datos fiscales de la tienda</p>
            <StoreFiscalForm storeSlug={slug} initial={{ rfc: account.rfc ?? "", taxRegime: account.taxRegime ?? "", legalName: account.legalName ?? "" }} regimes={TAX_REGIMES} />
            {!account.rfc && <p className="mt-2 text-[11px] text-amber-200">Sin RFC se retiene ISR al {settings.isrWithholdingNoRfcBps / 100}% de cada venta.</p>}
          </Panel>

          <Panel className="p-4">
            <p className="mb-3 text-xs font-semibold tracking-wider text-white/40 uppercase">Retiros de la tienda</p>
            <StoreBankForm storeSlug={slug} accounts={banks.map((b) => ({ id: b.id, label: `${b.bankName} · ${maskClabe(b.clabe)}` }))} />
            {banks.length > 0 && (
              <div className="mt-4 border-t border-line pt-4">
                <StorePayoutForm
                  storeSlug={slug}
                  balanceCents={account.wallet?.balanceCents ?? 0}
                  minPayoutCents={settings.minPayoutCents}
                  accounts={banks.map((b) => ({ id: b.id, label: `${b.bankName} · ${maskClabe(b.clabe)}` }))}
                />
              </div>
            )}
            {payouts.length > 0 && (
              <ul className="mt-4 space-y-1.5 border-t border-line pt-3 text-xs">
                {payouts.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-2">
                    <span className="text-white/60">
                      {formatMXN(p.amountCents)} · {fmt.format(p.createdAt)}
                      {p.speiReference ? ` · ${p.speiReference}` : ""}
                    </span>
                    <StatusBadge status={p.status} />
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}

function daysAgo(days: number) {
  return new Date(Date.now() - days * 864e5);
}

function Kpi({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value: string; sub?: string }) {
  return (
    <Panel className="p-4">
      <div className="flex items-center justify-between">
        <p className="text-xs text-white/50">{label}</p>
        {icon}
      </div>
      <p className="mt-2 text-xl font-bold tracking-tight tabular-nums sm:text-2xl">{value}</p>
      {sub && <p className="mt-0.5 text-[11px] text-white/40">{sub}</p>}
    </Panel>
  );
}
