import "server-only";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { LedgerError, postLedgerEntryForUser } from "@/lib/ledger";
import { openCheckout, releaseCheckout, reserveListing, restockListing } from "@/lib/checkout";
import { acquireLock, clearFlag, hasFlag, releaseLock, setFlag } from "@/lib/redis";
import { notifications, type NotificationInput } from "@/lib/notifications";
import { formatMXN } from "@/lib/config";
import { lootEarlyAccessFor } from "@/lib/xp";
import { BADGE_RULES, LOOT_EARLY_ACCESS_LEVEL } from "@/lib/xp-rules";

export const LOOT_PAYMENT_WINDOW_MS = 10 * 60_000;
export const LOOT_MAX_ITEMS_PER_USER = 10;
const MAX_EVENT_HOURS = 72;
const SOLD_OUT_FLAG_MS = 4000;

export class LootError extends LedgerError {
  constructor(
    message: string,
    readonly status: 409 | 422 | 429 = 422,
  ) {
    super(message);
  }
}

type Actor = { id: string; name: string | null; role: string; storeId: string | null; suspendedAt?: Date | null };
type ManagedStore = { storeId: string; accountId: string };

const soldOutKey = (itemId: string) => `loot:soldout:${itemId}`;

function parseDate(value: string, label: string) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw new LootError(`${label} inválida.`);
  return d;
}

function validateWindow(startsAt: Date, endsAt: Date) {
  if (endsAt <= startsAt) throw new LootError("El cierre debe ser después de la apertura.");
  if (endsAt.getTime() - startsAt.getTime() > MAX_EVENT_HOURS * 3600_000) throw new LootError(`Un drop puede durar máximo ${MAX_EVENT_HOURS} h.`);
}

function cleanImage(url: string | undefined | null) {
  const value = url?.trim();
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:") throw new Error("protocol");
    return parsed.toString().slice(0, 500);
  } catch {
    throw new LootError("La imagen debe ser una URL https.");
  }
}

export const LOOT_MAX_EARLY_ACCESS_SECONDS = 600;

export type LootEventInput = {
  title: string;
  description?: string;
  imageUrl?: string;
  startsAt: string;
  endsAt: string;
  maxItemsPerUser: number;
  earlyAccessSeconds?: number;
};

function normalizeEvent(input: LootEventInput) {
  const title = input.title?.trim().slice(0, 90);
  if (!title || title.length < 3) throw new LootError("Ponle un título al drop.");
  const startsAt = parseDate(input.startsAt, "Fecha de apertura");
  const endsAt = parseDate(input.endsAt, "Fecha de cierre");
  validateWindow(startsAt, endsAt);
  const max = Math.floor(Number(input.maxItemsPerUser));
  if (!(max >= 1 && max <= LOOT_MAX_ITEMS_PER_USER)) throw new LootError(`El límite por usuario debe estar entre 1 y ${LOOT_MAX_ITEMS_PER_USER}.`);
  const early = input.earlyAccessSeconds === undefined ? 60 : Math.floor(Number(input.earlyAccessSeconds));
  if (!(early >= 0 && early <= LOOT_MAX_EARLY_ACCESS_SECONDS)) throw new LootError(`El acceso anticipado VIP debe estar entre 0 y ${LOOT_MAX_EARLY_ACCESS_SECONDS} segundos.`);
  return {
    title,
    description: input.description?.trim().slice(0, 600) || null,
    imageUrl: cleanImage(input.imageUrl),
    startsAt,
    endsAt,
    maxItemsPerUser: max,
    earlyAccessSeconds: early,
  };
}

async function managedEvent(store: ManagedStore, eventId: string) {
  const event = await db.lootEvent.findFirst({ where: { id: eventId, storeId: store.storeId }, include: { items: true } });
  if (!event) throw new LootError("Drop no encontrado en esta tienda.");
  return event;
}

export async function createLootEvent(actor: Actor, store: ManagedStore, input: LootEventInput) {
  const data = normalizeEvent(input);
  if (data.startsAt <= new Date()) throw new LootError("La apertura debe ser en el futuro.");
  return db.lootEvent.create({ data: { ...data, storeId: store.storeId, createdById: actor.id } });
}

export async function updateLootEvent(store: ManagedStore, eventId: string, input: LootEventInput) {
  const event = await managedEvent(store, eventId);
  const data = normalizeEvent(input);
  const now = new Date();
  if (event.status === "ACTIVE" && event.startsAt <= now) throw new LootError("El drop ya abrió: no se puede editar.");
  if (event.status !== "DRAFT" && event.status !== "ACTIVE") throw new LootError("Este drop ya cerró.");
  if (data.startsAt <= now) throw new LootError("La apertura debe ser en el futuro.");
  if (event.status === "ACTIVE") await assertNoOverlap(store.storeId, data.startsAt, data.endsAt, event.id);
  return db.lootEvent.update({ where: { id: event.id }, data });
}

async function assertNoOverlap(storeId: string, startsAt: Date, endsAt: Date, exceptId: string) {
  const clash = await db.lootEvent.findFirst({ where: { storeId, status: "ACTIVE", id: { not: exceptId }, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } } });
  if (clash) throw new LootError(`Se empalma con el drop "${clash.title}". Solo puede haber un drop publicado a la vez por tienda.`);
}

export async function addLootItem(store: ManagedStore, eventId: string, input: { listingId: string; quantity: number; dropPriceCents: number }) {
  const event = await managedEvent(store, eventId);
  if (event.status !== "DRAFT" && !(event.status === "ACTIVE" && event.startsAt > new Date())) throw new LootError("Solo puedes agregar cartas antes de la apertura.");
  const quantity = Math.floor(Number(input.quantity));
  const price = Math.round(Number(input.dropPriceCents));
  if (!(quantity >= 1 && quantity <= 500)) throw new LootError("Cantidad inválida.");
  if (!(price >= 1000 && price <= 100_000_000)) throw new LootError("El precio de drop debe ser de al menos $10.");
  const listing = await db.listing.findFirst({ where: { id: input.listingId, sellerId: store.accountId, officialStoreId: store.storeId }, include: { catalog: true } });
  if (!listing) throw new LootError("La carta debe ser del inventario oficial de la tienda.");
  if (listing.quantity < quantity) throw new LootError(`Solo hay ${listing.quantity} de ${listing.catalog.name} en inventario.`);

  await db.$transaction(async (tx) => {
    await reserveListing(tx, listing.id, quantity);
    const existing = await tx.lootItem.findUnique({ where: { eventId_listingId: { eventId, listingId: listing.id } } });
    if (existing) {
      await tx.lootItem.update({ where: { id: existing.id }, data: { totalQuantity: { increment: quantity }, dropPriceCents: price } });
    } else {
      await tx.lootItem.create({ data: { eventId, listingId: listing.id, catalogId: listing.catalogId, dropPriceCents: price, totalQuantity: quantity, sortOrder: event.items.length } });
    }
  });
  return listing.catalog.name;
}

export async function removeLootItem(store: ManagedStore, itemId: string) {
  const item = await db.lootItem.findFirst({ where: { id: itemId, event: { storeId: store.storeId } }, include: { event: true } });
  if (!item) throw new LootError("Carta del drop no encontrada.");
  if (item.claimedQuantity > 0 || item.returnedAt) throw new LootError("Esta carta ya tiene reclamos.");
  if (item.event.status === "ACTIVE" && item.event.startsAt <= new Date()) throw new LootError("El drop ya abrió.");
  await db.$transaction(async (tx) => {
    const deleted = await tx.lootItem.deleteMany({ where: { id: item.id, claimedQuantity: 0, returnedAt: null } });
    if (deleted.count !== 1) throw new LootError("Esta carta cambió; recarga la página.");
    await restockListing(tx, item.listingId, item.totalQuantity);
  });
}

export async function publishLootEvent(store: ManagedStore, eventId: string) {
  const event = await managedEvent(store, eventId);
  if (event.status !== "DRAFT") throw new LootError("Este drop ya fue publicado o cerrado.");
  if (event.items.length === 0) throw new LootError("Agrega al menos una carta antes de publicar.");
  if (event.startsAt <= new Date()) throw new LootError("La apertura ya pasó: cambia la fecha antes de publicar.");
  await assertNoOverlap(store.storeId, event.startsAt, event.endsAt, event.id);
  const updated = await db.lootEvent.updateMany({ where: { id: event.id, status: "DRAFT" }, data: { status: "ACTIVE", publishedAt: new Date() } });
  if (updated.count !== 1) throw new LootError("El drop cambió; recarga la página.");
}

/** Returns the units that were not claimed to the store listings. */
async function returnLeftovers(eventId: string, now: Date) {
  const items = await db.lootItem.findMany({ where: { eventId, returnedAt: null } });
  for (const item of items) {
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "loot_items" WHERE id = ${item.id} FOR UPDATE`;
      const fresh = await tx.lootItem.findUniqueOrThrow({ where: { id: item.id } });
      if (fresh.returnedAt) return;
      const leftover = fresh.totalQuantity - fresh.claimedQuantity;
      if (leftover > 0) await restockListing(tx, fresh.listingId, leftover);
      await tx.lootItem.update({ where: { id: fresh.id }, data: { totalQuantity: fresh.claimedQuantity, returnedAt: now } });
    });
  }
}

export async function cancelLootEvent(store: ManagedStore, eventId: string) {
  const event = await managedEvent(store, eventId);
  if (event.status !== "DRAFT" && event.status !== "ACTIVE") throw new LootError("Este drop ya cerró.");
  if (event.items.some((i) => i.claimedQuantity > 0)) throw new LootError("Ya hay reclamos: deja que el drop termine.");
  const now = new Date();
  const updated = await db.lootEvent.updateMany({ where: { id: event.id, status: { in: ["DRAFT", "ACTIVE"] } }, data: { status: "CANCELLED", closedAt: now } });
  if (updated.count !== 1) throw new LootError("El drop cambió; recarga la página.");
  await returnLeftovers(event.id, now);
}

/**
 * When a user may press "Reclamar". VIPs (LOOT_HUNTER / MTY_LEGEND badge or level ≥ 5) get
 * earlyAccessSeconds before startsAt; everyone else waits for startsAt.
 */
export function claimOpensAt(event: { startsAt: Date; earlyAccessSeconds: number }, earlyAccess = false) {
  return earlyAccess && event.earlyAccessSeconds > 0 ? new Date(event.startsAt.getTime() - event.earlyAccessSeconds * 1000) : event.startsAt;
}

export const LOOT_EARLY_ACCESS_RULE = `Insignia Loot Hunter (${BADGE_RULES.LOOT_HUNTER_PICKUPS} drops recogidos), MTY Legend o nivel ${LOOT_EARLY_ACCESS_LEVEL}+`;

export type ClaimResult = { claimId: string; checkoutId: string; expiresAt: string; priceCents: number; cardName: string };

/**
 * Atomic claim of one unit. Layers:
 *  1. Redis (optional): sold-out short-circuit and a per-user SET NX PX lock that absorbs double clicks.
 *  2. PostgreSQL: per-(event,user) advisory lock for maxItemsPerUser and a conditional UPDATE
 *     (claimed_quantity < total_quantity) so exactly one request wins each unit.
 */
export async function claimLootItem(actor: Actor, itemId: string, retried = false): Promise<ClaimResult> {
  if (actor.suspendedAt) throw new LootError("Tu cuenta está suspendida.");
  const item = await db.lootItem.findUnique({ where: { id: itemId }, include: { event: { include: { store: true } }, catalog: true } });
  if (!item) throw new LootError("Esta carta no existe en el drop.");
  const { event } = item;
  const now = new Date();
  if (event.status !== "ACTIVE") throw new LootError("Este drop no está activo.");
  const earlyAccess = event.startsAt > now ? await lootEarlyAccessFor(actor.id) : false;
  if (claimOpensAt(event, earlyAccess) > now) {
    const inVipWindow = claimOpensAt(event, true) <= now;
    throw new LootError(
      inVipWindow
        ? `Ahora solo pueden reclamar quienes tienen acceso anticipado VIP (${LOOT_EARLY_ACCESS_RULE}). Abre para todos cuando el contador llegue a cero.`
        : "El drop aún no abre. ¡Espera a que el contador llegue a cero!",
      409,
    );
  }
  if (event.endsAt <= now || item.returnedAt) throw new LootError("El drop ya cerró.");
  if (actor.id === event.store.accountUserId || (actor.role === "STORE_STAFF" && actor.storeId === event.storeId)) {
    throw new LootError("El staff de la tienda no puede reclamar su propio drop.");
  }
  if (!retried && (await hasFlag(soldOutKey(itemId)))) throw new LootError("¡Agotado! Alguien fue más rápido.", 409);

  const userLock = await acquireLock(`loot:user:${event.id}:${actor.id}`, 5000);
  if (userLock === "busy") throw new LootError("Ya estamos procesando tu reclamo.", 429);
  try {
    const settings = await getSettings();
    const outcome = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext(${event.id}), hashtext(${actor.id}))`;
      const mine = await tx.lootClaim.count({ where: { eventId: event.id, userId: actor.id, status: { in: ["RESERVED", "PAID"] } } });
      if (mine >= event.maxItemsPerUser) {
        throw new LootError(`Límite alcanzado: máximo ${event.maxItemsPerUser} ${event.maxItemsPerUser === 1 ? "pieza" : "piezas"} por persona en este drop.`);
      }
      const won = await tx.$executeRaw`UPDATE "loot_items" SET "claimed_quantity" = "claimed_quantity" + 1 WHERE "id" = ${itemId} AND "claimed_quantity" < "total_quantity" AND "returned_at" IS NULL`;
      if (won !== 1) return null;
      const expiresAt = new Date(Date.now() + LOOT_PAYMENT_WINDOW_MS);
      const opened = await openCheckout(tx, {
        buyerId: actor.id,
        lines: [{ listingId: item.listingId, storeId: event.storeId, quantity: 1, unitPriceCents: item.dropPriceCents }],
        walletAppliedCents: 0,
        settings,
        description: `Hora de Loot: ${item.catalog.name}`,
        source: "LOOT",
        preReserved: true,
        deferPayment: true,
        expiresAt,
      });
      const claim = await tx.lootClaim.create({
        data: { eventId: event.id, itemId, userId: actor.id, priceCents: item.dropPriceCents, expiresAt, checkoutId: opened.checkoutId },
      });
      return { claimId: claim.id, checkoutId: opened.checkoutId, expiresAt: expiresAt.toISOString(), priceCents: item.dropPriceCents, cardName: item.catalog.name };
    });

    if (!outcome) {
      if (!retried) {
        const freed = await releaseExpiredLootClaims(now, { itemId });
        if (freed.released.length > 0) return claimLootItem(actor, itemId, true);
      }
      await setFlag(soldOutKey(itemId), SOLD_OUT_FLAG_MS);
      throw new LootError("¡Agotado! Alguien fue más rápido.", 409);
    }
    await notifications.notify([
      {
        userId: actor.id,
        event: "LOOT_CLAIMED",
        title: "¡Lo apartaste! Tienes 10 minutos",
        body: `${item.catalog.name} a ${formatMXN(item.dropPriceCents)} en ${event.store.name}. Paga antes de 10 min o se libera para alguien más.`,
        href: `/loot/${event.store.slug}`,
      },
    ]);
    return outcome;
  } finally {
    await releaseLock(userLock);
  }
}

/** Releases RESERVED claims whose 10-minute payment window passed (cron + lazily on page loads / sold-out claims). */
export async function releaseExpiredLootClaims(now = new Date(), scope: { itemId?: string; eventId?: string } = {}) {
  const stale = await db.lootClaim.findMany({
    where: { status: "RESERVED", expiresAt: { lte: now }, ...(scope.itemId ? { itemId: scope.itemId } : {}), ...(scope.eventId ? { eventId: scope.eventId } : {}) },
    include: { item: { include: { catalog: true } }, event: { include: { store: true } } },
    take: 200,
  });
  const released: string[] = [];
  const outbox: NotificationInput[] = [];
  for (const claim of stale) {
    if (!claim.checkoutId) continue;
    const done = await db.$transaction((tx) => releaseCheckout(tx, claim.checkoutId!, "EXPIRED"));
    if (!done) continue;
    released.push(claim.id);
    await clearFlag(soldOutKey(claim.itemId));
    outbox.push({
      userId: claim.userId,
      event: "LOOT_CLAIM_EXPIRED",
      title: "Se liberó tu apartado",
      body: `No pagaste ${claim.item.catalog.name} en 10 minutos y regresó al drop de ${claim.event.store.name}.`,
      href: `/loot/${claim.event.store.slug}`,
    });
  }
  await notifications.notify(outbox);
  return { released };
}

/** Cron: closes drops whose endsAt passed and returns leftovers to the store listings. */
export async function endDueLootEvents(now = new Date()) {
  const due = await db.lootEvent.findMany({ where: { status: "ACTIVE", endsAt: { lte: now } }, select: { id: true } });
  const ended: string[] = [];
  for (const { id } of due) {
    const updated = await db.lootEvent.updateMany({ where: { id, status: "ACTIVE" }, data: { status: "ENDED", closedAt: now } });
    if (updated.count !== 1) continue;
    await returnLeftovers(id, now);
    ended.push(id);
  }
  return { ended };
}

/** Cron: same-day claim passes that were not picked up are cancelled, refunded and returned to stock. */
export async function expireLootPickups(now = new Date()) {
  const stale = await db.order.findMany({
    where: { status: "READY_FOR_PICKUP", pickupDeadlineAt: { lte: now } },
    include: { listing: { include: { catalog: true } }, store: true },
  });
  const expired: string[] = [];
  const outbox: NotificationInput[] = [];
  for (const order of stale) {
    const done = await db.$transaction(async (tx) => {
      const claimed = await tx.order.updateMany({
        where: { id: order.id, status: "READY_FOR_PICKUP", pickedUpAt: null },
        data: { status: "CANCELLED", cancelReason: "Pase de Loot vencido: no se recogió el mismo día" },
      });
      if (claimed.count !== 1) return false;
      await postLedgerEntryForUser(tx, order.buyerId, {
        amountCents: order.amountCents,
        type: "ESCROW_REFUND",
        description: `Reembolso: pase de Loot de ${order.listing.catalog.name} vencido sin recoger`,
        orderId: order.id,
      });
      await restockListing(tx, order.listingId, order.quantity);
      return true;
    });
    if (!done) continue;
    expired.push(order.code);
    outbox.push({
      userId: order.buyerId,
      event: "LOOT_PICKUP_EXPIRED",
      title: "Tu pase de Loot venció",
      body: `No recogiste ${order.listing.catalog.name} hoy en ${order.store?.name ?? "la tienda"}. Te devolvimos ${formatMXN(order.amountCents)} a tu Wallet.`,
      href: `/pedidos/${order.id}`,
      data: { orderCode: order.code },
    });
  }
  await notifications.notify(outbox);
  return { expired };
}

export type LootRoom = NonNullable<Awaited<ReturnType<typeof lootRoom>>>;

/** Public data for /loot/[storeSlug]: the live or next published drop of the store. */
export async function lootRoom(storeSlug: string, viewerId: string | null) {
  const store = await db.store.findUnique({ where: { slug: storeSlug } });
  if (!store || !store.active) return null;
  const now = new Date();
  let event = await db.lootEvent.findFirst({
    where: { storeId: store.id, status: "ACTIVE", endsAt: { gt: now } },
    orderBy: { startsAt: "asc" },
    include: { items: { include: { catalog: true, listing: true }, orderBy: { sortOrder: "asc" } } },
  });
  const earlyAccess = event ? await lootEarlyAccessFor(viewerId) : false;
  if (event && claimOpensAt(event, true) <= now) {
    await releaseExpiredLootClaims(now, { eventId: event.id });
    event = await db.lootEvent.findUniqueOrThrow({ where: { id: event.id }, include: { items: { include: { catalog: true, listing: true }, orderBy: { sortOrder: "asc" } } } });
  }
  const last = event
    ? null
    : await db.lootEvent.findFirst({ where: { storeId: store.id, status: { in: ["ENDED", "ACTIVE"] }, endsAt: { lte: now } }, orderBy: { endsAt: "desc" }, select: { title: true, endsAt: true } });
  const claims =
    event && viewerId
      ? await db.lootClaim.findMany({
          where: { eventId: event.id, userId: viewerId, status: { in: ["RESERVED", "PAID"] } },
          include: { item: { include: { catalog: true } }, checkout: { include: { orders: { select: { id: true, code: true, status: true } } } } },
          orderBy: { createdAt: "asc" },
        })
      : [];
  return {
    serverNow: now.toISOString(),
    store: { id: store.id, slug: store.slug, name: store.name, address: store.address, hours: store.hours, accent: store.accent, zone: store.zone },
    lastEvent: last ? { title: last.title, endsAt: last.endsAt.toISOString() } : null,
    earlyAccess,
    earlyAccessRule: LOOT_EARLY_ACCESS_RULE,
    event: event
      ? {
          id: event.id,
          title: event.title,
          description: event.description,
          imageUrl: event.imageUrl ?? event.items[0]?.catalog.imageUrl ?? null,
          startsAt: event.startsAt.toISOString(),
          opensAt: claimOpensAt(event, earlyAccess).toISOString(),
          publicOpensAt: event.startsAt.toISOString(),
          earlyAccessSeconds: event.earlyAccessSeconds,
          endsAt: event.endsAt.toISOString(),
          maxItemsPerUser: event.maxItemsPerUser,
          items: event.items.map((i) => ({
            id: i.id,
            name: i.catalog.name,
            setName: i.catalog.setName,
            setCode: i.catalog.setCode,
            imageUrl: i.catalog.imageUrl,
            game: i.catalog.game,
            condition: i.listing.condition,
            finish: i.listing.finish,
            language: i.listing.language,
            dropPriceCents: i.dropPriceCents,
            regularPriceCents: i.listing.priceCents,
            total: i.totalQuantity,
            remaining: Math.max(0, i.totalQuantity - i.claimedQuantity),
          })),
        }
      : null,
    myClaims: claims.map((c) => ({
      id: c.id,
      status: c.status,
      cardName: c.item.catalog.name,
      imageUrl: c.item.catalog.imageUrl,
      priceCents: c.priceCents,
      expiresAt: c.expiresAt.toISOString(),
      checkoutId: c.checkoutId,
      orderId: c.checkout?.orders[0]?.id ?? null,
      orderCode: c.checkout?.orders[0]?.code ?? null,
    })),
  };
}

/** Upcoming and live drops across stores for /loot. */
export async function listLootDrops() {
  const now = new Date();
  return db.lootEvent.findMany({
    where: { status: "ACTIVE", endsAt: { gt: now } },
    orderBy: { startsAt: "asc" },
    take: 30,
    include: { store: true, items: { include: { catalog: true }, orderBy: { sortOrder: "asc" } } },
  });
}
