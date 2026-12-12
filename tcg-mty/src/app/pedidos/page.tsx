import { Suspense } from "react";
import Link from "next/link";
import { Package } from "lucide-react";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { formatMXN } from "@/lib/config";
import { CardImage } from "@/components/CardImage";
import { OrderStatusBadge, StoreBadge } from "@/components/CardBadges";
import { EmptyState, PageHeader, PageSkeleton } from "@/components/ui";

export default function OrdersPage(props: PageProps<"/pedidos">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Orders {...props} />
    </Suspense>
  );
}

async function Orders({ searchParams }: PageProps<"/pedidos">) {
  const [sp, user] = await Promise.all([searchParams, getCurrentUser()]);
  const tab = sp.tab === "ventas" ? "ventas" : "compras";
  const where = tab === "ventas" ? { sellerId: user.id } : { buyerId: user.id };
  const [orders, buyCount, sellCount] = await Promise.all([
    db.order.findMany({ where, include: { listing: { include: { catalog: true } }, store: true, buyer: true, seller: true }, orderBy: { createdAt: "desc" } }),
    db.order.count({ where: { buyerId: user.id, status: { in: ["ESCROW_HELD", "READY_FOR_PICKUP"] } } }),
    db.order.count({ where: { sellerId: user.id, status: { in: ["ESCROW_HELD", "READY_FOR_PICKUP"] } } }),
  ]);

  const tabCls = (active: boolean) => `flex-1 rounded-lg px-4 py-2 text-center text-sm font-semibold transition ${active ? "bg-white text-ink" : "text-white/60 hover:text-white"}`;

  return (
    <div>
      <PageHeader eyebrow={user.name ?? user.email ?? undefined} title="Mis pedidos" description="Compras protegidas con Escrow y ventas pendientes de depositar en tienda." />

      <div className="mb-5 flex max-w-sm rounded-xl border border-line bg-panel p-1">
        <Link href="/pedidos" className={tabCls(tab === "compras")}>
          Compras {buyCount > 0 && <span className="ml-1 rounded-full bg-gold px-1.5 text-[10px] text-ink">{buyCount}</span>}
        </Link>
        <Link href="/pedidos?tab=ventas" className={tabCls(tab === "ventas")}>
          Ventas {sellCount > 0 && <span className="ml-1 rounded-full bg-gold px-1.5 text-[10px] text-ink">{sellCount}</span>}
        </Link>
      </div>

      {orders.length === 0 ? (
        <EmptyState icon={<Package className="size-8" />} title={tab === "ventas" ? "Aún no tienes ventas" : "Aún no tienes compras"}>
          {tab === "ventas" ? "Publica una carta para empezar a vender." : "Explora el Marketplace y compra con Escrow."}
        </EmptyState>
      ) : (
        <div className="space-y-2.5">
          {orders.map((o) => {
            const counterpart = tab === "ventas" ? o.buyer.name : o.seller.name;
            const hint =
              o.channel === "IN_PERSON"
                ? "Venta presencial en mesa"
                : tab === "ventas"
                  ? o.status === "ESCROW_HELD"
                    ? "Lleva la carta a la tienda y muestra tu QR de depósito"
                    : o.status === "READY_FOR_PICKUP"
                      ? "Depositada · esperando al comprador"
                      : o.status === "COMPLETED"
                        ? `Pagado: ${formatMXN(o.amountCents - o.feeCents)}`
                        : "Cancelado"
                  : o.status === "ESCROW_HELD"
                    ? "Esperando que el vendedor deposite"
                    : o.status === "READY_FOR_PICKUP"
                      ? "¡Lista! Recoge con tu QR + PIN"
                      : o.status === "COMPLETED"
                        ? "Entregada"
                        : "Reembolsado";
            return (
              <Link key={o.id} href={`/pedidos/${o.id}`} className="flex items-center gap-3 rounded-2xl border border-line bg-panel p-3 transition hover:bg-panel-2 sm:gap-4">
                <CardImage src={o.listing.catalog.imageUrl} alt={o.listing.catalog.name} foil={o.listing.finish === "FOIL"} className="w-14 shrink-0 sm:w-16" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate font-semibold">{o.listing.catalog.name}</p>
                    <OrderStatusBadge status={o.status} />
                  </div>
                  <p className="mt-0.5 text-xs text-white/45">
                    {o.code} · {tab === "ventas" ? "Comprador" : "Vendedor"}: {counterpart}
                  </p>
                  <p className="mt-1 text-xs text-white/70">{hint}</p>
                  {o.store && (
                    <div className="mt-1">
                      <StoreBadge name={o.store.name} zone={o.store.zone} />
                    </div>
                  )}
                </div>
                <p className="shrink-0 text-right font-bold tabular-nums">{formatMXN(o.amountCents)}</p>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
