import { Suspense } from "react";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/session";
import { ensureStoreAccount } from "@/lib/stores";
import { unlockedListingWhere } from "@/lib/listings";
import { PageHeader, PageSkeleton } from "@/components/ui";
import { AuctionCreateForm } from "@/components/AuctionCreateForm";

export default function NewAuctionPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewAuction />
    </Suspense>
  );
}

async function NewAuction() {
  const user = await requireRole(["SELLER", "STORE_STAFF", "SUPER_ADMIN"], "/perfil?vendedor=1");
  const official = user.role === "STORE_STAFF" && user.storeId ? await ensureStoreAccount(user.storeId) : null;
  const ownerId = official?.id ?? user.id;
  const [listings, stores] = await Promise.all([
    db.listing.findMany({
      where: { sellerId: ownerId, status: "ACTIVE", quantity: { gt: 0 }, ...(official ? { officialStoreId: user.storeId } : {}), ...unlockedListingWhere(new Date()) },
      include: { catalog: true },
      orderBy: { catalog: { name: "asc" } },
      take: 300,
    }),
    db.store.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
  ]);

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        eyebrow={official ? `Tienda oficial · ${user.store?.name}` : "Vendedor verificado"}
        title="Nueva subasta"
        description="Elige una carta o arma un lote con tu inventario activo. Mientras la subasta esté viva, esas piezas salen del marketplace."
      />
      <AuctionCreateForm
        listings={listings.map((l) => ({
          id: l.id,
          name: l.catalog.name,
          setCode: l.catalog.setCode,
          imageUrl: l.catalog.imageUrl,
          condition: l.condition,
          finish: l.finish,
          language: l.language,
          quantity: l.quantity,
          priceCents: l.priceCents,
          preferredStoreId: l.preferredStoreId,
        }))}
        stores={stores.map((s) => ({ id: s.id, name: s.name, zone: s.zone }))}
        forcedStoreId={official ? user.storeId : null}
      />
    </div>
  );
}
