import "server-only";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { LedgerError } from "@/lib/ledger";
import { openCheckout } from "@/lib/checkout";
import { unlockedListingWhere } from "@/lib/listings";
import { notifications, type NotificationInput } from "@/lib/notifications";
import { formatMXN } from "@/lib/config";
import { MP_MIN_CHARGE_CENTS } from "@/lib/payments/mercadopago";

export const OFFER_TTL_HOURS = 24;
export const OFFER_MIN_CENTS = 1000;
export const OFFER_MIN_RATIO = 0.2;
const MAX_ITEMS = 20;
const MAX_REVISIONS = 12;

type Actor = { id: string; name: string | null };

export class OfferError extends LedgerError {}

/** Splits `total` across weights proportionally; rounding remainder goes to the largest weights first. */
export function allocateProportionally(total: number, weights: number[]) {
  const sum = weights.reduce((s, w) => s + w, 0);
  if (sum <= 0) throw new OfferError("Total de lista inválido.");
  const raw = weights.map((w) => (total * w) / sum);
  const out = raw.map(Math.floor);
  let remainder = total - out.reduce((s, v) => s + v, 0);
  const order = raw.map((v, i) => ({ i, frac: v - Math.floor(v) })).sort((a, b) => b.frac - a.frac);
  for (let k = 0; remainder > 0; k = (k + 1) % order.length, remainder--) out[order[k].i] += 1;
  return out;
}

function validateAmount(amountCents: number, listTotalCents: number) {
  if (!Number.isInteger(amountCents) || amountCents <= 0) throw new OfferError("Monto inválido.");
  if (amountCents >= listTotalCents) throw new OfferError(`La oferta debe ser menor al precio de lista (${formatMXN(listTotalCents)}). Para pagar el precio completo agrégalo al carrito.`);
  const min = Math.max(OFFER_MIN_CENTS, Math.ceil(listTotalCents * OFFER_MIN_RATIO));
  if (amountCents < min) throw new OfferError(`La oferta mínima para estas cartas es ${formatMXN(min)}.`);
}

const nextExpiry = () => new Date(Date.now() + OFFER_TTL_HOURS * 3600_000);

export async function createOffer(buyer: Actor, input: { items: { listingId: string; quantity: number }[]; amountCents: number; message?: string }) {
  const items = input.items.filter((i) => i.quantity > 0).slice(0, MAX_ITEMS);
  if (items.length === 0) throw new OfferError("Selecciona al menos una publicación.");
  const ids = [...new Set(items.map((i) => i.listingId))];
  if (ids.length !== items.length) throw new OfferError("Hay publicaciones repetidas en la oferta.");

  const listings = await db.listing.findMany({
    where: { id: { in: ids }, status: "ACTIVE", quantity: { gt: 0 }, ...unlockedListingWhere(new Date()) },
    include: { catalog: true, seller: { select: { id: true, suspendedAt: true } } },
  });
  if (listings.length !== ids.length) throw new OfferError("Alguna publicación ya no está disponible.");
  const sellerIds = new Set(listings.map((l) => l.sellerId));
  if (sellerIds.size !== 1) throw new OfferError("Una oferta solo puede incluir publicaciones del mismo vendedor.");
  const sellerId = listings[0].sellerId;
  if (sellerId === buyer.id) throw new OfferError("No puedes ofertar por tus propias publicaciones.");
  if (listings[0].seller.suspendedAt) throw new OfferError("Este vendedor no está recibiendo ofertas.");
  if (listings.some((l) => l.officialStoreId)) throw new OfferError("El inventario de tiendas oficiales tiene precio fijo y no acepta ofertas.");

  const byId = new Map(listings.map((l) => [l.id, l]));
  for (const item of items) {
    const l = byId.get(item.listingId)!;
    if (!Number.isInteger(item.quantity) || item.quantity > l.quantity) throw new OfferError(`Solo hay ${l.quantity} disponibles de ${l.catalog.name}.`);
  }
  const listTotal = items.reduce((s, i) => s + byId.get(i.listingId)!.priceCents * i.quantity, 0);
  validateAmount(input.amountCents, listTotal);

  const clash = await db.offer.findFirst({
    where: { buyerId: buyer.id, status: { in: ["PENDING", "COUNTERED"] }, items: { some: { listingId: { in: ids } } } },
    select: { id: true },
  });
  if (clash) throw new OfferError("Ya tienes una oferta abierta por alguna de estas cartas.");

  const message = input.message?.trim().slice(0, 280) || null;
  const offer = await db.offer.create({
    data: {
      buyerId: buyer.id,
      sellerId,
      offeredAmountCents: input.amountCents,
      listTotalCents: listTotal,
      turn: "SELLER",
      message,
      expiresAt: nextExpiry(),
      items: { create: items.map((i) => ({ listingId: i.listingId, quantity: i.quantity, listUnitPriceCents: byId.get(i.listingId)!.priceCents })) },
      revisions: { create: { actor: "BUYER", amountCents: input.amountCents, message } },
    },
  });
  await notifications.notify([
    {
      userId: sellerId,
      event: "OFFER_RECEIVED",
      title: "Nueva oferta",
      body: `${buyer.name ?? "Un comprador"} ofrece ${formatMXN(input.amountCents)} por ${items.length === 1 ? byId.get(items[0].listingId)!.catalog.name : `${items.length} publicaciones`} (lista ${formatMXN(listTotal)}). Vence en ${OFFER_TTL_HOURS} h.`,
      href: `/ofertas?tab=recibidas#${offer.id}`,
    },
  ]);
  return offer;
}

export type OfferResponse = { action: "ACCEPT" } | { action: "REJECT"; message?: string } | { action: "COUNTER"; amountCents: number; message?: string } | { action: "WITHDRAW" };

export type OfferResult = { status: string; checkoutId?: string; paymentRequired?: boolean; message: string };

export async function respondToOffer(actor: Actor, offerId: string, response: OfferResponse): Promise<OfferResult> {
  const offer = await db.offer.findUnique({
    where: { id: offerId },
    include: { items: { include: { listing: { include: { catalog: true } } } }, buyer: true, seller: true, _count: { select: { revisions: true } } },
  });
  if (!offer) throw new OfferError("Oferta no encontrada.");
  const side = offer.buyerId === actor.id ? "BUYER" : offer.sellerId === actor.id ? "SELLER" : null;
  if (!side) throw new OfferError("Esta oferta no te pertenece.");
  if (offer.status !== "PENDING" && offer.status !== "COUNTERED") throw new OfferError("Esta oferta ya está cerrada.");
  if (offer.expiresAt <= new Date()) throw new OfferError("Esta oferta expiró.");
  const counterpart = side === "BUYER" ? offer.sellerId : offer.buyerId;
  const label = offer.items.length === 1 ? offer.items[0].listing.catalog.name : `${offer.items.length} publicaciones`;
  const href = `/ofertas?tab=${side === "BUYER" ? "recibidas" : "enviadas"}#${offer.id}`;

  if (response.action === "WITHDRAW") {
    if (side !== "BUYER") throw new OfferError("Solo el comprador puede retirar la oferta.");
    const updated = await db.offer.updateMany({ where: { id: offer.id, status: { in: ["PENDING", "COUNTERED"] } }, data: { status: "WITHDRAWN", respondedAt: new Date() } });
    if (updated.count !== 1) throw new OfferError("Esta oferta ya está cerrada.");
    await notifications.notify([{ userId: counterpart, event: "OFFER_WITHDRAWN", title: "Oferta retirada", body: `${actor.name ?? "El comprador"} retiró su oferta por ${label}.`, href }]);
    return { status: "WITHDRAWN", message: "Oferta retirada." };
  }

  if (offer.turn !== side) throw new OfferError("Estás esperando la respuesta de la otra parte.");

  if (response.action === "REJECT") {
    const message = response.message?.trim().slice(0, 280) || null;
    const updated = await db.offer.updateMany({ where: { id: offer.id, status: { in: ["PENDING", "COUNTERED"] }, turn: side }, data: { status: "REJECTED", respondedAt: new Date() } });
    if (updated.count !== 1) throw new OfferError("La oferta cambió; recarga la página.");
    if (message) await db.offerRevision.create({ data: { offerId: offer.id, actor: side, amountCents: offer.offeredAmountCents, message } });
    await notifications.notify([{ userId: counterpart, event: "OFFER_REJECTED", title: "Oferta rechazada", body: `Tu oferta de ${formatMXN(offer.offeredAmountCents)} por ${label} fue rechazada.${message ? ` “${message}”` : ""}`, href }]);
    return { status: "REJECTED", message: "Oferta rechazada." };
  }

  if (response.action === "COUNTER") {
    if (offer._count.revisions >= MAX_REVISIONS) throw new OfferError("Se alcanzó el máximo de contraofertas. Acepta o rechaza.");
    validateAmount(response.amountCents, offer.listTotalCents);
    if (response.amountCents === offer.offeredAmountCents) throw new OfferError("La contraoferta debe ser un monto distinto.");
    const message = response.message?.trim().slice(0, 280) || null;
    const updated = await db.offer.updateMany({
      where: { id: offer.id, status: { in: ["PENDING", "COUNTERED"] }, turn: side },
      data: { status: "COUNTERED", offeredAmountCents: response.amountCents, turn: side === "BUYER" ? "SELLER" : "BUYER", expiresAt: nextExpiry(), respondedAt: new Date() },
    });
    if (updated.count !== 1) throw new OfferError("La oferta cambió; recarga la página.");
    await db.offerRevision.create({ data: { offerId: offer.id, actor: side, amountCents: response.amountCents, message } });
    await notifications.notify([
      {
        userId: counterpart,
        event: "OFFER_COUNTERED",
        title: "Contraoferta recibida",
        body: `${actor.name ?? (side === "SELLER" ? "El vendedor" : "El comprador")} propone ${formatMXN(response.amountCents)} por ${label}. Tienes ${OFFER_TTL_HOURS} h para responder.`,
        href,
      },
    ]);
    return { status: "COUNTERED", message: "Contraoferta enviada." };
  }

  const settings = await getSettings();
  const agreed = offer.offeredAmountCents;
  const lines = offer.items.map((i) => ({ i, weight: i.listUnitPriceCents * i.quantity }));
  const allocation = allocateProportionally(agreed, lines.map((l) => l.weight));
  const buyerWallet = await db.wallet.findUnique({ where: { userId: offer.buyerId } });
  let walletApplied = Math.min(buyerWallet?.balanceCents ?? 0, agreed);
  if (agreed - walletApplied > 0 && agreed - walletApplied < MP_MIN_CHARGE_CENTS) walletApplied = Math.max(0, agreed - MP_MIN_CHARGE_CENTS);

  const result = await db.$transaction(async (tx) => {
    const claimed = await tx.offer.updateMany({
      where: { id: offer.id, status: { in: ["PENDING", "COUNTERED"] }, turn: side, expiresAt: { gt: new Date() } },
      data: { status: "ACCEPTED", respondedAt: new Date() },
    });
    if (claimed.count !== 1) throw new OfferError("La oferta cambió o expiró; recarga la página.");
    const opened = await openCheckout(tx, {
      buyerId: offer.buyerId,
      lines: lines.map(({ i }, idx) => ({
        listingId: i.listingId,
        storeId: i.listing.preferredStoreId,
        quantity: i.quantity,
        unitPriceCents: Math.floor(allocation[idx] / i.quantity),
        lineTotalCents: allocation[idx],
      })),
      walletAppliedCents: walletApplied,
      settings,
      description: "Oferta aceptada",
      source: "OFFER",
    });
    await tx.offer.update({ where: { id: offer.id }, data: { checkoutId: opened.checkoutId } });
    await tx.offerRevision.create({ data: { offerId: offer.id, actor: side, amountCents: agreed, message: "Aceptada" } });
    return opened;
  });

  const outbox: NotificationInput[] = [...result.outbox];
  if (result.paymentId) {
    outbox.push({
      userId: offer.buyerId,
      event: "OFFER_ACCEPTED",
      title: "¡Oferta aceptada! Completa tu pago",
      body: `Acordaron ${formatMXN(agreed)} por ${label}. Apartamos las cartas ${Math.round(settings.checkoutTtlMinutes / 60)} h; paga ${formatMXN(result.external)} para cerrar la compra.`,
      href: `/ofertas?tab=enviadas#${offer.id}`,
    });
    if (side === "BUYER") {
      outbox.push({ userId: offer.sellerId, event: "OFFER_ACCEPTED", title: "Contraoferta aceptada", body: `El comprador aceptó ${formatMXN(agreed)} por ${label}. Te avisaremos al confirmar el pago.`, href });
    }
  } else {
    outbox.push({
      userId: side === "SELLER" ? offer.buyerId : offer.sellerId,
      event: "OFFER_ACCEPTED",
      title: "Oferta aceptada",
      body: `Trato cerrado en ${formatMXN(agreed)} por ${label}. El pago quedó en Escrow.`,
      href: side === "SELLER" ? "/pedidos" : "/pedidos?tab=ventas",
    });
  }
  await notifications.notify(outbox);
  return {
    status: "ACCEPTED",
    checkoutId: result.checkoutId,
    paymentRequired: Boolean(result.paymentId),
    message: result.paymentId ? "Oferta aceptada. El comprador debe completar el pago." : "Oferta aceptada y pagada con saldo: el pedido ya está en Escrow.",
  };
}

/** Cron step: closes offers whose 24 h window passed without a response. */
export async function expireOffers(now = new Date()) {
  const stale = await db.offer.findMany({
    where: { status: { in: ["PENDING", "COUNTERED"] }, expiresAt: { lte: now } },
    include: { items: { include: { listing: { include: { catalog: true } } } } },
  });
  const expired: string[] = [];
  const outbox: NotificationInput[] = [];
  for (const offer of stale) {
    const updated = await db.offer.updateMany({ where: { id: offer.id, status: { in: ["PENDING", "COUNTERED"] }, expiresAt: { lte: now } }, data: { status: "EXPIRED" } });
    if (updated.count !== 1) continue;
    expired.push(offer.id);
    const label = offer.items.length === 1 ? offer.items[0].listing.catalog.name : `${offer.items.length} publicaciones`;
    for (const userId of [offer.buyerId, offer.sellerId]) {
      outbox.push({ userId, event: "OFFER_EXPIRED", title: "Oferta expirada", body: `La negociación por ${label} (${formatMXN(offer.offeredAmountCents)}) venció sin respuesta.`, href: "/ofertas" });
    }
  }
  return { expired, outbox };
}
