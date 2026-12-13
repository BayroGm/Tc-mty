import { Suspense } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { db } from "@/lib/db";
import { COUNTER_ROLES, requireRole } from "@/lib/session";
import { ensureStoreAccount, resolveManagedStore } from "@/lib/stores";
import { PageHeader, PageSkeleton } from "@/components/ui";
import { LootManager } from "@/components/LootManager";

export default function StoreLootPage(props: PageProps<"/store-dashboard/loot">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <StoreLoot {...props} />
    </Suspense>
  );
}

async function StoreLoot({ searchParams }: PageProps<"/store-dashboard/loot">) {
  const [sp, user] = await Promise.all([searchParams, requireRole(COUNTER_ROLES)]);
  const store = await resolveManagedStore(user, typeof sp.store === "string" ? sp.store : null);
  const account = await ensureStoreAccount(store.id);
  const [events, inventory] = await Promise.all([
    db.lootEvent.findMany({
      where: { storeId: store.id },
      orderBy: { startsAt: "desc" },
      take: 12,
      include: {
        items: { include: { catalog: true }, orderBy: { sortOrder: "asc" } },
        claims: {
          where: { status: { in: ["RESERVED", "PAID"] } },
          include: { user: { select: { name: true, email: true } }, item: { include: { catalog: true } }, checkout: { include: { orders: { select: { code: true, status: true, pickupCode: true } } } } },
          orderBy: { createdAt: "asc" },
        },
      },
    }),
    db.listing.findMany({
      where: { sellerId: account.id, officialStoreId: store.id, status: "ACTIVE", quantity: { gt: 0 } },
      include: { catalog: true },
      orderBy: { catalog: { name: "asc" } },
      take: 400,
    }),
  ]);
  const appUrl = (process.env.APP_URL ?? process.env.AUTH_URL ?? "").replace(/\/$/, "");
  const slug = user.role === "SUPER_ADMIN" ? store.slug : null;

  return (
    <div className="mx-auto max-w-5xl">
      <Link href={slug ? `/store-dashboard?store=${slug}` : "/store-dashboard"} className="mb-4 inline-flex items-center gap-1.5 text-sm text-white/55 hover:text-white">
        <ArrowLeft className="size-4" /> Portal de tienda
      </Link>
      <PageHeader
        eyebrow={`Hora de Loot · ${store.name}`}
        title="Drops relámpago"
        description="Programa un drop con stock limitado y precio especial. Al abrir, el primero en reclamar se lleva la pieza y tiene 10 minutos para pagar; el pase QR solo vale para recoger ese mismo día."
      />
      <LootManager
        storeSlug={slug}
        shareUrl={`${appUrl}/loot/${store.slug}`}
        inventory={inventory.map((l) => ({ id: l.id, name: l.catalog.name, setCode: l.catalog.setCode, condition: l.condition, finish: l.finish, language: l.language, quantity: l.quantity, priceCents: l.priceCents }))}
        events={events.map((e) => ({
          id: e.id,
          title: e.title,
          description: e.description ?? "",
          imageUrl: e.imageUrl ?? "",
          status: e.status,
          startsAt: e.startsAt.toISOString(),
          endsAt: e.endsAt.toISOString(),
          maxItemsPerUser: e.maxItemsPerUser,
          earlyAccessSeconds: e.earlyAccessSeconds,
          items: e.items.map((i) => ({
            id: i.id,
            name: i.catalog.name,
            setCode: i.catalog.setCode,
            imageUrl: i.catalog.imageUrl,
            dropPriceCents: i.dropPriceCents,
            total: i.totalQuantity,
            claimed: i.claimedQuantity,
            sold: i.soldQuantity,
          })),
          claims: e.claims.map((c) => ({
            id: c.id,
            status: c.status,
            cardName: c.item.catalog.name,
            buyer: c.user.name ?? c.user.email ?? "Comprador",
            priceCents: c.priceCents,
            expiresAt: c.expiresAt.toISOString(),
            orderCode: c.checkout?.orders[0]?.code ?? null,
            orderStatus: c.checkout?.orders[0]?.status ?? null,
            pickupCode: c.checkout?.orders[0]?.pickupCode ?? null,
          })),
        }))}
      />
    </div>
  );
}
