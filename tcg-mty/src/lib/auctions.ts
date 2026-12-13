import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { LedgerError } from "@/lib/ledger";
import { openCheckout, reserveListing, restockListing, settleCheckoutWithWallet } from "@/lib/checkout";
import { allocateProportionally } from "@/lib/offers";
import { unlockedListingWhere } from "@/lib/listings";
import { ensureStoreAccount } from "@/lib/stores";
import { notifications, type NotificationInput } from "@/lib/notifications";
import { COUNTER_ROLES, SELLER_ROLES, hasRole } from "@/lib/session";
import { formatMXN } from "@/lib/config";

type Tx = Prisma.TransactionClient;

export const ANTI_SNIPE_WINDOW_MS = 120_000;
export const ANTI_SNIPE_EXTENSION_MS = 120_000;
export const AUCTION_PAYMENT_HOURS = 24;
export const AUCTION_MIN_DURATION_MINUTES = 10;
export const AUCTION_MAX_DURATION_MINUTES = 7 * 24 * 60;
export const AUCTION_MIN_START_CENTS = 1000;
export const AUCTION_MIN_INCREMENT_CENTS = 500;
const MAX_LOT_ITEMS = 20;
const MAX_SCHEDULE_AHEAD_MS = 14 * 24 * 3600_000;

export class AuctionError extends LedgerError {}

type Actor = { id: string; name: string | null; role: string; storeId: string | null; suspendedAt?: Date | null };

export type CreateAuctionInput = {
  title?: string;
  description?: string;
  items: { listingId: string; quantity: number }[];
  startPriceCents: number;
  minIncrementCents: number;
  buyoutPriceCents?: number | null;
  durationMinutes: number;
  storeId?: string;
  startsAt?: string | null;
};

function int(value: unknown) {
  return typeof value === "number" && Number.isInteger(value) ? value : NaN;
}

/** Whose inventory the actor auctions: their own, or the official store account when they are store staff. */
async function resolveInventoryOwner(actor: Actor) {
  if (actor.suspendedAt) throw new AuctionError("Tu cuenta está suspendida.");
  if (actor.role === "STORE_STAFF") {
    if (!actor.storeId) throw new AuctionError("Tu cuenta de staff no está vinculada a una tienda.");
    const account = await ensureStoreAccount(actor.storeId);
    return { ownerId: account.id, forcedStoreId: actor.storeId, official: true };
  }
  if (!hasRole(actor, SELLER_ROLES)) throw new AuctionError("Solo vendedores verificados o tiendas oficiales pueden subastar.");
  return { ownerId: actor.id, forcedStoreId: null as string | null, official: false };
}

export async function createAuction(actor: Actor, input: CreateAuctionInput) {
  const owner = await resolveInventoryOwner(actor);
  const startPrice = int(input.startPriceCents);
  const increment = int(input.minIncrementCents);
  const buyout = input.buyoutPriceCents == null ? null : int(input.buyoutPriceCents);
  const duration = int(input.durationMinutes);
  if (!(startPrice >= AUCTION_MIN_START_CENTS)) throw new AuctionError(`El precio inicial mínimo es ${formatMXN(AUCTION_MIN_START_CENTS)}.`);
  if (!(increment >= AUCTION_MIN_INCREMENT_CENTS)) throw new AuctionError(`El incremento mínimo por puja es ${formatMXN(AUCTION_MIN_INCREMENT_CENTS)}.`);
  if (buyout !== null && !(buyout >= startPrice + increment)) throw new AuctionError("La Compra Inmediata debe superar el precio inicial al menos por un incremento.");
  if (!(duration >= AUCTION_MIN_DURATION_MINUTES && duration <= AUCTION_MAX_DURATION_MINUTES)) {
    throw new AuctionError(`La duración debe estar entre ${AUCTION_MIN_DURATION_MINUTES} minutos y 7 días.`);
  }

  const now = new Date();
  let startsAt = now;
  if (input.startsAt) {
    const parsed = new Date(input.startsAt);
    if (Number.isNaN(parsed.getTime())) throw new AuctionError("Fecha de inicio inválida.");
    if (parsed.getTime() > now.getTime() + MAX_SCHEDULE_AHEAD_MS) throw new AuctionError("Solo puedes programar subastas con hasta 14 días de anticipación.");
    if (parsed > now) startsAt = parsed;
  }
  const endsAt = new Date(startsAt.getTime() + duration * 60_000);

  const items = (input.items ?? []).filter((i) => int(i.quantity) > 0).slice(0, MAX_LOT_ITEMS);
  if (items.length === 0) throw new AuctionError("Selecciona al menos una carta de tu inventario.");
  const ids = [...new Set(items.map((i) => i.listingId))];
  if (ids.length !== items.length) throw new AuctionError("Hay cartas repetidas en el lote.");

  const listings = await db.listing.findMany({
    where: { id: { in: ids }, sellerId: owner.ownerId, status: "ACTIVE", ...unlockedListingWhere(now) },
    include: { catalog: true },
  });
  if (listings.length !== ids.length) throw new AuctionError("Alguna carta ya no está activa en tu inventario.");

  const storeId = owner.forcedStoreId ?? input.storeId ?? listings[0].preferredStoreId;
  const store = await db.store.findFirst({ where: { id: storeId, active: true } });
  if (!store) throw new AuctionError("Elige una tienda afiliada de Monterrey válida para la entrega.");
  const byId = new Map(listings.map((l) => [l.id, l]));
  for (const item of items) {
    const l = byId.get(item.listingId)!;
    if (item.quantity > l.quantity) throw new AuctionError(`Solo tienes ${l.quantity} de ${l.catalog.name}.`);
    if (owner.official && l.officialStoreId !== store.id) throw new AuctionError(`${l.catalog.name} no pertenece al inventario de ${store.name}.`);
  }

  const defaultTitle =
    items.length === 1
      ? `${items[0].quantity > 1 ? `${items[0].quantity}× ` : ""}${byId.get(items[0].listingId)!.catalog.name}`
      : `Lote de ${items.reduce((s, i) => s + i.quantity, 0)} cartas: ${items
          .slice(0, 3)
          .map((i) => byId.get(i.listingId)!.catalog.name)
          .join(", ")}${items.length > 3 ? "…" : ""}`;
  const title = (input.title?.trim() || defaultTitle).slice(0, 120);
  const description = input.description?.trim().slice(0, 1000) || null;

  return db.$transaction(async (tx) => {
    for (const item of items) await reserveListing(tx, item.listingId, item.quantity);
    return tx.auction.create({
      data: {
        title,
        description,
        sellerId: owner.ownerId,
        createdById: actor.id,
        storeId: store.id,
        startPriceCents: startPrice,
        minIncrementCents: increment,
        buyoutPriceCents: buyout,
        status: startsAt > now ? "SCHEDULED" : "LIVE",
        startsAt,
        endsAt,
        originalEndsAt: endsAt,
        items: { create: items.map((i) => ({ listingId: i.listingId, quantity: i.quantity, listUnitPriceCents: byId.get(i.listingId)!.priceCents })) },
      },
    });
  });
}

type LockedAuction = Prisma.AuctionGetPayload<{ include: { items: { include: { listing: { include: { catalog: true } } } }; store: { include: { staff: { select: { id: true } } } } } }>;

async function lockAuction(tx: Tx, auctionId: string): Promise<LockedAuction> {
  await tx.$queryRaw`SELECT id FROM "auctions" WHERE id = ${auctionId} FOR UPDATE`;
  const auction = await tx.auction.findUnique({
    where: { id: auctionId },
    include: { items: { include: { listing: { include: { catalog: true } } } }, store: { include: { staff: { select: { id: true } } } } },
  });
  if (!auction) throw new AuctionError("Subasta no encontrada.");
  return auction;
}

function assertCanBuy(auction: LockedAuction, actor: Actor) {
  if (actor.suspendedAt) throw new AuctionError("Tu cuenta está suspendida.");
  if (auction.sellerId === actor.id || auction.createdById === actor.id) throw new AuctionError("No puedes pujar en tu propia subasta.");
  if (hasRole(actor, COUNTER_ROLES) && actor.role === "STORE_STAFF" && actor.storeId === auction.storeId && auction.items.some((i) => i.listing.officialStoreId)) {
    throw new AuctionError("El staff de la tienda no puede pujar por su propio inventario.");
  }
}

function assertOpen(auction: LockedAuction, now: Date) {
  if (auction.status !== "LIVE" && auction.status !== "SCHEDULED") throw new AuctionError("Esta subasta ya cerró.");
  if (auction.startsAt > now) throw new AuctionError("La subasta aún no comienza.");
  if (auction.endsAt <= now) throw new AuctionError("La subasta ya terminó.");
}

export function minNextBidCents(auction: { currentBidCents: number | null; startPriceCents: number; minIncrementCents: number }) {
  return auction.currentBidCents === null ? auction.startPriceCents : auction.currentBidCents + auction.minIncrementCents;
}

function lotLabel(auction: { title: string }) {
  return auction.title.length > 60 ? `${auction.title.slice(0, 57)}…` : auction.title;
}

function lotLines(auction: LockedAuction, amountCents: number) {
  const weights = auction.items.map((i) => i.listUnitPriceCents * i.quantity);
  const allocation = allocateProportionally(amountCents, weights);
  return auction.items.map((i, idx) => ({
    listingId: i.listingId,
    storeId: auction.storeId,
    quantity: i.quantity,
    unitPriceCents: Math.floor(allocation[idx] / i.quantity),
    lineTotalCents: allocation[idx],
  }));
}

export async function placeBid(actor: Actor, auctionId: string, amountCents: number) {
  const amount = int(amountCents);
  if (!(amount > 0)) throw new AuctionError("Monto de puja inválido.");
  const outbox: NotificationInput[] = [];
  const result = await db.$transaction(async (tx) => {
    const auction = await lockAuction(tx, auctionId);
    const now = new Date();
    assertOpen(auction, now);
    assertCanBuy(auction, actor);
    const min = minNextBidCents(auction);
    if (amount < min) throw new AuctionError(`La puja mínima ahora es ${formatMXN(min)}.`);
    if (auction.buyoutPriceCents !== null && amount >= auction.buyoutPriceCents) {
      throw new AuctionError(`Tu puja alcanza la Compra Inmediata (${formatMXN(auction.buyoutPriceCents)}): usa ese botón para cerrarla ya.`);
    }
    const leading = auction.winningBidId ? await tx.bid.findUnique({ where: { id: auction.winningBidId } }) : null;
    if (leading?.bidderId === actor.id) throw new AuctionError("Ya tienes la puja más alta.");

    const remaining = auction.endsAt.getTime() - now.getTime();
    const extend = remaining <= ANTI_SNIPE_WINDOW_MS;
    const endsAt = extend ? new Date(auction.endsAt.getTime() + ANTI_SNIPE_EXTENSION_MS) : auction.endsAt;
    if (leading) await tx.bid.update({ where: { id: leading.id }, data: { status: "OUTBID" } });
    const bid = await tx.bid.create({ data: { auctionId, bidderId: actor.id, amountCents: amount, extendedEnd: extend } });
    await tx.auction.update({
      where: { id: auctionId },
      data: {
        status: "LIVE",
        currentBidCents: amount,
        bidCount: { increment: 1 },
        winningBidId: bid.id,
        endsAt,
        extensions: extend ? { increment: 1 } : undefined,
        version: { increment: 1 },
      },
    });
    if (leading) {
      outbox.push({
        userId: leading.bidderId,
        event: "AUCTION_OUTBID",
        title: "Te superaron en una subasta",
        body: `Nueva puja de ${formatMXN(amount)} en ${lotLabel(auction)}. La mínima para recuperarla es ${formatMXN(amount + auction.minIncrementCents)}.`,
        href: `/subastas/${auctionId}`,
      });
    }
    return { bidId: bid.id, amountCents: amount, endsAt, extended: extend };
  });
  await notifications.notify(outbox);
  return result;
}

export async function buyoutAuction(actor: Actor, auctionId: string, payWithWallet: boolean) {
  const settings = await getSettings();
  const outbox: NotificationInput[] = [];
  const result = await db.$transaction(async (tx) => {
    const auction = await lockAuction(tx, auctionId);
    const now = new Date();
    assertOpen(auction, now);
    assertCanBuy(auction, actor);
    const price = auction.buyoutPriceCents;
    if (price === null) throw new AuctionError("Esta subasta no tiene Compra Inmediata.");
    if (auction.currentBidCents !== null && auction.currentBidCents >= price) throw new AuctionError("Las pujas ya alcanzaron el precio de Compra Inmediata.");

    const previous = await tx.bid.findMany({ where: { auctionId, status: { in: ["ACTIVE", "OUTBID"] } }, select: { bidderId: true } });
    await tx.bid.updateMany({ where: { auctionId, status: { in: ["ACTIVE", "OUTBID"] } }, data: { status: "CANCELLED" } });
    const bid = await tx.bid.create({ data: { auctionId, bidderId: actor.id, amountCents: price, status: "WON" } });
    const opened = await openCheckout(tx, {
      buyerId: actor.id,
      lines: lotLines(auction, price),
      walletAppliedCents: 0,
      settings,
      description: "Compra Inmediata de subasta",
      source: "AUCTION",
      preReserved: true,
      deferPayment: true,
      expiresAt: new Date(now.getTime() + AUCTION_PAYMENT_HOURS * 3600_000),
    });
    await tx.auction.update({
      where: { id: auctionId },
      data: {
        status: "ENDED",
        currentBidCents: price,
        bidCount: { increment: 1 },
        winnerId: actor.id,
        winningBidId: bid.id,
        wonByBuyout: true,
        checkoutId: opened.checkoutId,
        endsAt: now,
        closedAt: now,
        closedReason: "Compra Inmediata",
        version: { increment: 1 },
      },
    });

    let paid = false;
    if (payWithWallet) {
      const wallet = await tx.wallet.findUnique({ where: { userId: actor.id } });
      if ((wallet?.balanceCents ?? 0) >= price) {
        outbox.push(...(await settleCheckoutWithWallet(tx, opened.checkoutId, actor.id, settings)));
        paid = true;
      }
    }

    for (const bidderId of new Set(previous.map((b) => b.bidderId))) {
      if (bidderId === actor.id) continue;
      outbox.push({
        userId: bidderId,
        event: "AUCTION_CANCELLED",
        title: "Subasta cerrada por Compra Inmediata",
        body: `${lotLabel(auction)} se vendió en ${formatMXN(price)} por Compra Inmediata. Tus pujas quedaron canceladas.`,
        href: `/subastas/${auctionId}`,
      });
    }
    outbox.push({
      userId: auction.sellerId,
      event: "AUCTION_SOLD",
      title: "¡Compra Inmediata en tu subasta!",
      body: `${actor.name ?? "Un comprador"} compró ${lotLabel(auction)} en ${formatMXN(price)}. ${paid ? "El pago ya está en Escrow." : `Tiene ${AUCTION_PAYMENT_HOURS} h para pagar.`}`,
      href: `/subastas/${auctionId}`,
    });
    if (!paid) {
      outbox.push({
        userId: actor.id,
        event: "AUCTION_WON",
        title: "Compra Inmediata apartada",
        body: `Paga ${formatMXN(price)} de ${lotLabel(auction)} en las próximas ${AUCTION_PAYMENT_HOURS} h para asegurarla en Escrow.`,
        href: `/subastas/${auctionId}`,
      });
    }
    return { checkoutId: opened.checkoutId, paid, amountCents: price };
  });
  await notifications.notify(outbox);
  return result;
}

/**
 * Closes an auction whose endsAt passed. Idempotent: the row lock + status check let the cron, the live
 * stream and page loads all call it safely. With a winner it opens a 24 h pending-payment checkout.
 */
export async function closeAuction(auctionId: string, now = new Date()) {
  const settings = await getSettings();
  const outbox: NotificationInput[] = [];
  const outcome = await db.$transaction(async (tx) => {
    const auction = await lockAuction(tx, auctionId);
    if ((auction.status !== "LIVE" && auction.status !== "SCHEDULED") || auction.endsAt > now) return null;
    const leading = auction.winningBidId ? await tx.bid.findUnique({ where: { id: auction.winningBidId } }) : null;

    if (!leading) {
      for (const item of auction.items) await restockListing(tx, item.listingId, item.quantity);
      await tx.auction.update({ where: { id: auctionId }, data: { status: "ENDED", closedAt: now, closedReason: "Terminó sin pujas", version: { increment: 1 } } });
      outbox.push({
        userId: auction.sellerId,
        event: "AUCTION_NO_BIDS",
        title: "Subasta sin pujas",
        body: `${lotLabel(auction)} terminó sin pujas. Las cartas regresaron a tu inventario activo.`,
        href: `/subastas/${auctionId}`,
      });
      return "no_bids" as const;
    }

    const opened = await openCheckout(tx, {
      buyerId: leading.bidderId,
      lines: lotLines(auction, leading.amountCents),
      walletAppliedCents: 0,
      settings,
      description: "Subasta ganada",
      source: "AUCTION",
      preReserved: true,
      deferPayment: true,
      expiresAt: new Date(now.getTime() + AUCTION_PAYMENT_HOURS * 3600_000),
    });
    await tx.bid.update({ where: { id: leading.id }, data: { status: "WON" } });
    await tx.auction.update({
      where: { id: auctionId },
      data: { status: "ENDED", winnerId: leading.bidderId, checkoutId: opened.checkoutId, closedAt: now, closedReason: "Ganada por puja", version: { increment: 1 } },
    });
    outbox.push(
      {
        userId: leading.bidderId,
        event: "AUCTION_WON",
        title: "¡Ganaste la subasta!",
        body: `${lotLabel(auction)} es tuya por ${formatMXN(leading.amountCents)}. Paga en las próximas ${AUCTION_PAYMENT_HOURS} h para asegurarla en Escrow.`,
        href: `/subastas/${auctionId}`,
      },
      {
        userId: auction.sellerId,
        event: "AUCTION_SOLD",
        title: "Tu subasta terminó",
        body: `${lotLabel(auction)} cerró en ${formatMXN(leading.amountCents)} con ${auction.bidCount} pujas. El ganador tiene ${AUCTION_PAYMENT_HOURS} h para pagar.`,
        href: `/subastas/${auctionId}`,
      },
    );
    return "won" as const;
  });
  if (outcome) await notifications.notify(outbox);
  return outcome;
}

export async function cancelAuction(actor: Actor, auctionId: string) {
  await db.$transaction(async (tx) => {
    const auction = await lockAuction(tx, auctionId);
    const owner = auction.sellerId === actor.id || auction.createdById === actor.id || actor.role === "SUPER_ADMIN" || (actor.role === "STORE_STAFF" && actor.storeId === auction.storeId && auction.items.some((i) => i.listing.officialStoreId));
    if (!owner) throw new AuctionError("No puedes cancelar esta subasta.");
    if (auction.status !== "LIVE" && auction.status !== "SCHEDULED") throw new AuctionError("Esta subasta ya cerró.");
    if (auction.bidCount > 0) throw new AuctionError("Ya hay pujas: la subasta debe terminar.");
    for (const item of auction.items) await restockListing(tx, item.listingId, item.quantity);
    await tx.auction.update({ where: { id: auctionId }, data: { status: "CANCELLED", closedAt: new Date(), closedReason: "Cancelada por el vendedor", version: { increment: 1 } } });
  });
}

/** Cron step: starts scheduled auctions and closes every auction whose time ran out. */
export async function processDueAuctions(now = new Date()) {
  await db.auction.updateMany({ where: { status: "SCHEDULED", startsAt: { lte: now }, endsAt: { gt: now } }, data: { status: "LIVE", version: { increment: 1 } } });
  const due = await db.auction.findMany({ where: { status: { in: ["LIVE", "SCHEDULED"] }, endsAt: { lte: now } }, select: { id: true } });
  const closed: string[] = [];
  const errors: string[] = [];
  for (const { id } of due) {
    try {
      const outcome = await closeAuction(id, now);
      if (outcome) closed.push(id);
    } catch (error) {
      errors.push(`subasta ${id}: ${error instanceof Error ? error.message : "error"}`);
    }
  }
  return { closed, errors };
}

function maskName(name: string | null | undefined) {
  const clean = (name ?? "Postor").trim() || "Postor";
  return clean.length <= 2 ? `${clean[0]}***` : `${clean.slice(0, 2)}***`;
}

export type AuctionSnapshot = Awaited<ReturnType<typeof auctionSnapshot>>;

/** Public live state of an auction. Lazily closes it when its time is up. */
export async function auctionSnapshot(auctionId: string, viewerId: string | null) {
  const head = await db.auction.findUnique({ where: { id: auctionId }, select: { status: true, endsAt: true, startsAt: true } });
  if (!head) return null;
  const now = new Date();
  if ((head.status === "LIVE" || head.status === "SCHEDULED") && head.endsAt <= now) await closeAuction(auctionId, now);
  else if (head.status === "SCHEDULED" && head.startsAt <= now) {
    await db.auction.updateMany({ where: { id: auctionId, status: "SCHEDULED" }, data: { status: "LIVE", version: { increment: 1 } } });
  }

  const auction = await db.auction.findUniqueOrThrow({
    where: { id: auctionId },
    include: {
      items: { include: { listing: { include: { catalog: true } } } },
      store: true,
      seller: { select: { id: true, name: true, handle: true } },
      checkout: { include: { payment: true } },
      bids: { orderBy: { createdAt: "desc" }, take: 30, include: { bidder: { select: { name: true, handle: true } } } },
    },
  });
  const leading = auction.bids.find((b) => b.id === auction.winningBidId) ?? null;
  const open = auction.status === "LIVE" || auction.status === "SCHEDULED";
  const isWinner = Boolean(viewerId && auction.winnerId === viewerId);
  return {
    id: auction.id,
    version: auction.version,
    serverNow: new Date().toISOString(),
    title: auction.title,
    description: auction.description,
    status: auction.status,
    closedReason: auction.closedReason,
    startsAt: auction.startsAt.toISOString(),
    endsAt: auction.endsAt.toISOString(),
    originalEndsAt: auction.originalEndsAt.toISOString(),
    extensions: auction.extensions,
    startPriceCents: auction.startPriceCents,
    minIncrementCents: auction.minIncrementCents,
    currentBidCents: auction.currentBidCents,
    minNextBidCents: minNextBidCents(auction),
    buyoutPriceCents: auction.buyoutPriceCents,
    buyoutAvailable: open && auction.buyoutPriceCents !== null && (auction.currentBidCents ?? 0) < auction.buyoutPriceCents,
    wonByBuyout: auction.wonByBuyout,
    bidCount: auction.bidCount,
    store: { name: auction.store.name, address: auction.store.address, slug: auction.store.slug },
    seller: { name: auction.seller.name ?? auction.seller.handle ?? "Vendedor", official: auction.items.some((i) => i.listing.officialStoreId) },
    isSeller: Boolean(viewerId && (viewerId === auction.sellerId || viewerId === auction.createdById)),
    leadingIsYou: Boolean(viewerId && leading?.bidderId === viewerId),
    items: auction.items.map((i) => ({
      listingId: i.listingId,
      quantity: i.quantity,
      name: i.listing.catalog.name,
      setName: i.listing.catalog.setName,
      setCode: i.listing.catalog.setCode,
      imageUrl: i.listing.catalog.imageUrl,
      game: i.listing.catalog.game,
      condition: i.listing.condition,
      finish: i.listing.finish,
      language: i.listing.language,
      listUnitPriceCents: i.listUnitPriceCents,
    })),
    bids: auction.bids.map((b) => ({
      id: b.id,
      amountCents: b.amountCents,
      status: b.status,
      extendedEnd: b.extendedEnd,
      createdAt: b.createdAt.toISOString(),
      bidder: viewerId && b.bidderId === viewerId ? "Tú" : maskName(b.bidder.handle ?? b.bidder.name),
      mine: Boolean(viewerId && b.bidderId === viewerId),
    })),
    winner: isWinner
      ? {
          checkoutId: auction.checkoutId,
          checkoutStatus: auction.checkout?.status ?? null,
          payBy: auction.checkout?.expiresAt.toISOString() ?? null,
          amountCents: auction.checkout?.totalCents ?? auction.currentBidCents ?? 0,
          paymentId: auction.checkout?.payment?.id ?? null,
        }
      : null,
    hasWinner: Boolean(auction.winnerId),
  };
}

/** Cheap probe for the live stream: only the fields that tell whether a fresh snapshot is needed. */
export async function auctionPulse(auctionId: string) {
  return db.auction.findUnique({ where: { id: auctionId }, select: { version: true, status: true, endsAt: true, startsAt: true } });
}
