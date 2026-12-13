import "server-only";
import { db } from "@/lib/db";
import { unlockedListingWhere } from "@/lib/listings";
import type { BadgeName } from "@/lib/xp-rules";

export const HANDLE_PATTERN = /^[a-z0-9](?:[a-z0-9_-]{1,30}[a-z0-9])$/;
export const RESERVED_HANDLES = new Set([
  "admin",
  "api",
  "app",
  "ayuda",
  "carpeta",
  "carrito",
  "checkout",
  "comprar",
  "escanear",
  "login",
  "loot",
  "mostrador",
  "offline",
  "perfil",
  "soporte",
  "subastas",
  "tcgmty",
  "tienda",
  "tiendas",
  "wallet",
]);

/** Normalizes user input ("@Mi_Handle " → "mi_handle"); returns null when it is not a valid handle. */
export function normalizeHandle(input: string) {
  const handle = input.trim().replace(/^@+/, "").toLowerCase();
  return HANDLE_PATTERN.test(handle) ? handle : null;
}

export const PUBLIC_BINDER_LIMIT = 300;

export const appUrl = () => (process.env.APP_URL ?? process.env.AUTH_URL ?? "https://tcgmty.mx").replace(/\/$/, "");

export function publicProfileUrl(handle: string) {
  return `${appUrl()}/@${handle}`;
}

/** Lightweight header data (also used by generateMetadata and the OG image). */
export async function publicProfileHeader(handleInput: string) {
  const handle = normalizeHandle(decodeURIComponent(handleInput));
  if (!handle) return null;
  const user = await db.user.findUnique({
    where: { handle },
    select: {
      id: true,
      handle: true,
      name: true,
      image: true,
      avatarColor: true,
      tagline: true,
      level: true,
      xp: true,
      reputation: true,
      completedDealsCount: true,
      createdAt: true,
      suspendedAt: true,
      badges: { select: { badge: true }, orderBy: { awardedAt: "asc" } },
      storeAccountOf: { select: { id: true, name: true, slug: true } },
    },
  });
  if (!user || user.suspendedAt || !user.handle) return null;
  const now = new Date();
  const available = await db.listing.aggregate({
    where: { sellerId: user.id, status: "ACTIVE", quantity: { gt: 0 }, ...unlockedListingWhere(now) },
    _sum: { quantity: true },
    _count: { _all: true },
  });
  return {
    id: user.id,
    handle: user.handle,
    name: user.name ?? user.handle,
    image: user.image,
    avatarColor: user.avatarColor,
    tagline: user.tagline,
    level: user.level,
    xp: user.xp,
    reputation: user.reputation,
    completedDeals: user.completedDealsCount,
    memberSince: user.createdAt,
    badges: user.badges.map((b) => b.badge as BadgeName),
    storeAccount: user.storeAccountOf,
    cardsAvailable: available._sum.quantity ?? 0,
    listingsAvailable: available._count._all,
  };
}

export type PublicProfileHeader = NonNullable<Awaited<ReturnType<typeof publicProfileHeader>>>;

/** Trust metrics: average hours from sale to deposit, on-time rate and the store the user frequents most. */
export async function trustMetrics(userId: string) {
  const [deposit] = await db.$queryRaw<{ avg_hours: number | null; deposits: bigint; on_time: bigint }[]>`
    SELECT AVG(EXTRACT(EPOCH FROM ("deposited_at" - "created_at")) / 3600.0)::float8 AS avg_hours,
           COUNT(*) AS deposits,
           COUNT(*) FILTER (WHERE "deposited_at" <= "deposit_due_at") AS on_time
    FROM "orders"
    WHERE "seller_id" = ${userId} AND "channel" = 'ONLINE' AND "deposited_at" IS NOT NULL AND "deposit_due_at" IS NOT NULL`;

  const [store] = await db.$queryRaw<{ store_id: string; visits: bigint }[]>`
    SELECT "store_id", COUNT(*) AS visits FROM (
      SELECT "store_id" FROM "orders" WHERE ("seller_id" = ${userId} OR "buyer_id" = ${userId}) AND "store_id" IS NOT NULL AND "status" <> 'CANCELLED'
      UNION ALL
      SELECT "store_id" FROM "trades" WHERE ("initiator_id" = ${userId} OR "counterparty_id" = ${userId}) AND "status" IN ('COMPLETED', 'READY_FOR_SWAP', 'AWAITING_DEPOSITS')
      UNION ALL
      SELECT "preferred_store_id" AS "store_id" FROM "listings" WHERE "seller_id" = ${userId} AND "status" = 'ACTIVE'
    ) visits
    GROUP BY "store_id" ORDER BY visits DESC LIMIT 1`;

  const frequentStore = store ? await db.store.findUnique({ where: { id: store.store_id }, select: { id: true, name: true, zone: true, slug: true } }) : null;
  const deposits = Number(deposit?.deposits ?? 0);
  return {
    avgDepositHours: deposit?.avg_hours ?? null,
    deposits,
    onTimePct: deposits ? Math.round((Number(deposit.on_time) / deposits) * 100) : null,
    frequentStore,
  };
}

/** ACTIVE, unlocked inventory shown in the binder (store accounts show their official stock too). */
export async function publicBinder(userId: string) {
  const listings = await db.listing.findMany({
    where: { sellerId: userId, status: "ACTIVE", quantity: { gt: 0 }, ...unlockedListingWhere(new Date()) },
    include: { catalog: true, preferredStore: { select: { name: true } } },
    orderBy: [{ priceCents: "desc" }, { createdAt: "desc" }],
    take: PUBLIC_BINDER_LIMIT,
  });
  return listings.map((l) => ({
    id: l.id,
    name: l.catalog.name,
    setName: l.catalog.setName,
    setCode: l.catalog.setCode,
    game: l.catalog.game,
    imageUrl: l.catalog.imageUrl,
    condition: l.condition,
    language: l.language,
    finish: l.finish,
    priceCents: l.priceCents,
    quantity: l.quantity,
    storeName: l.preferredStore.name,
    official: Boolean(l.officialStoreId),
  }));
}

export type BinderCard = Awaited<ReturnType<typeof publicBinder>>[number];
