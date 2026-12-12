import { Suspense } from "react";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { paymentsEnabled } from "@/lib/payments/mercadopago";
import { PageHeader, PageSkeleton } from "@/components/ui";
import { CartView } from "@/components/CartView";
import { DecklistImporter } from "@/components/DecklistImporter";

export default function CartPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Cart />
    </Suspense>
  );
}

async function Cart() {
  const [user, settings] = await Promise.all([getCurrentUser(), getSettings()]);
  const [items, pending] = await Promise.all([
    db.cartItem.findMany({
      where: { userId: user.id },
      include: { listing: { include: { catalog: true, preferredStore: true, seller: { select: { name: true, handle: true } } } } },
      orderBy: { createdAt: "asc" },
    }),
    db.checkout.findMany({ where: { buyerId: user.id, status: "PENDING_PAYMENT" }, include: { payment: true }, orderBy: { createdAt: "desc" }, take: 3 }),
  ]);

  return (
    <div>
      <PageHeader eyebrow="Compra protegida con Escrow" title="Carrito" description={`Cada carta se recoge en su tienda de entrega con QR + PIN. Las cartas se apartan ${Math.round(settings.checkoutTtlMinutes / 60)} h mientras pagas.`} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0">
          <CartView
            balanceCents={user.wallet?.balanceCents ?? 0}
            paymentsEnabled={paymentsEnabled()}
            pending={pending.map((c) => ({ id: c.id, totalCents: c.totalCents, paymentId: c.payment?.id ?? null, initPoint: c.payment?.initPoint ?? null, expiresAt: c.expiresAt.toISOString() }))}
            items={items.map((i) => ({
              id: i.id,
              listingId: i.listingId,
              quantity: i.quantity,
              available: i.listing.status === "ACTIVE" ? i.listing.quantity : 0,
              game: i.listing.catalog.game,
              cardName: i.listing.catalog.name,
              setCode: i.listing.catalog.setCode,
              imageUrl: i.listing.catalog.imageUrl,
              condition: i.listing.condition,
              finish: i.listing.finish,
              language: i.listing.language,
              unitPriceCents: i.listing.priceCents,
              storeId: i.listing.preferredStoreId,
              storeName: i.listing.preferredStore.name,
              storeZone: i.listing.preferredStore.zone,
              sellerName: i.listing.seller.handle ?? i.listing.seller.name ?? "vendedor",
            }))}
          />
        </div>
        <div className="lg:sticky lg:top-16 lg:self-start">
          <DecklistImporter />
        </div>
      </div>
    </div>
  );
}
