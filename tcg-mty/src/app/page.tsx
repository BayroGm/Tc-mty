import { Suspense } from "react";
import { db } from "@/lib/db";
import { getOptionalUser } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { unlockedListingWhere } from "@/lib/listings";
import { PageSkeleton } from "@/components/ui";
import { MarketplaceGrid } from "@/components/MarketplaceGrid";

export default function HomePage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Marketplace />
    </Suspense>
  );
}

async function Marketplace() {
  const user = await getOptionalUser();
  const now = new Date();
  const [listings, stores, settings] = await Promise.all([
    db.listing.findMany({
      where: { status: "ACTIVE", quantity: { gt: 0 }, seller: { suspendedAt: null }, ...unlockedListingWhere(now) },
      include: { preferredStore: true, seller: true, catalog: true },
      orderBy: { createdAt: "desc" },
    }),
    db.store.findMany({ orderBy: { name: "asc" } }),
    getSettings(),
  ]);

  return (
    <MarketplaceGrid
      currentUserId={user?.id ?? null}
      currentUserName={user?.name ?? null}
      rate={settings.usdToMxnRate}
      stores={stores.map((s) => ({ id: s.id, name: s.name, zone: s.zone }))}
      listings={listings.map((l) => ({
        id: l.id,
        game: l.catalog.game,
        cardName: l.catalog.name,
        setName: l.catalog.setName,
        setCode: l.catalog.setCode,
        imageUrl: l.catalog.imageUrl,
        language: l.language,
        condition: l.condition,
        finish: l.finish,
        priceCents: l.priceCents,
        pricingMode: l.pricingMode,
        indexPct: l.indexPct,
        quantity: l.quantity,
        storeId: l.preferredStoreId,
        storeName: l.preferredStore.name,
        storeZone: l.preferredStore.zone,
        sellerId: l.sellerId,
        sellerName: l.seller.handle ?? l.seller.name ?? "vendedor",
        createdAt: l.createdAt.toISOString(),
      }))}
    />
  );
}
