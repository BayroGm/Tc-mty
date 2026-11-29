import { Suspense } from "react";
import Link from "next/link";
import { BookOpenCheck } from "lucide-react";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { formatBps, formatMXN } from "@/lib/config";
import { EmptyState, PageHeader, PageSkeleton, Panel, btn } from "@/components/ui";
import { BinderPicker } from "@/components/BinderPicker";
import { StatusBadge } from "@/components/CardBadges";

export default function BinderPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Binder />
    </Suspense>
  );
}

async function Binder() {
  const [user, settings] = await Promise.all([getCurrentUser(), getSettings()]);
  const now = new Date();
  const [listings, checkouts] = await Promise.all([
    db.listing.findMany({
      where: { sellerId: user.id, status: "ACTIVE", quantity: { gt: 0 } },
      include: { catalog: true, lockedByCheckout: true },
      orderBy: { catalog: { name: "asc" } },
    }),
    db.qrCheckout.findMany({ where: { sellerId: user.id }, include: { buyer: true, _count: { select: { items: true } } }, orderBy: { createdAt: "desc" }, take: 6 }),
  ]);

  return (
    <div>
      <PageHeader
        eyebrow="Venta presencial · QR Checkout"
        title="Mi carpeta"
        description={`¿Estás en la mesa de juego? Selecciona las cartas, genera un QR con el total y el comprador paga desde su Wallet. Las cartas se apartan ${settings.qrCheckoutTtlMinutes} min. Comisión presencial: ${formatBps(settings.qrFeeBps)}.`}
      />

      {listings.length === 0 ? (
        <EmptyState icon={<BookOpenCheck className="size-8" />} title="Tu carpeta está vacía">
          <p className="mb-4">Publica cartas para tenerlas disponibles en tu carpeta. (Prueba con Carlos o Luis desde la barra Demo).</p>
          <Link href="/publicar" className={btn.primary}>
            Publicar carta
          </Link>
        </EmptyState>
      ) : (
        <BinderPicker
          feeBps={settings.qrFeeBps}
          listings={listings.map((l) => ({
            id: l.id,
            game: l.catalog.game,
            cardName: l.catalog.name,
            imageUrl: l.catalog.imageUrl,
            condition: l.condition,
            finish: l.finish,
            language: l.language,
            priceCents: l.priceCents,
            quantity: l.quantity,
            lockedCode: l.lockedByCheckout && l.lockedByCheckout.status === "OPEN" && l.lockedByCheckout.expiresAt > now ? l.lockedByCheckout.code : null,
          }))}
        />
      )}

      {checkouts.length > 0 && (
        <div className="mt-10">
          <p className="mb-3 text-xs font-semibold tracking-wider text-white/40 uppercase">QRs recientes</p>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {checkouts.map((c) => {
              const status = c.status === "OPEN" && c.expiresAt <= now ? "EXPIRED" : c.status;
              return (
                <Link key={c.id} href={`/carpeta/${c.code}`}>
                  <Panel className="p-3 transition hover:bg-panel-2">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-sm font-semibold">{c.code}</span>
                      <StatusBadge status={status} />
                    </div>
                    <p className="mt-1 text-xs text-white/50">
                      {c._count.items} cartas · {formatMXN(c.subtotalCents)}
                      {c.buyer ? ` · ${c.buyer.name}` : ""}
                    </p>
                  </Panel>
                </Link>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
