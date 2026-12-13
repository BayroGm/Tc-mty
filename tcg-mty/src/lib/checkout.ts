import "server-only";
import type { CheckoutSource, Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { LedgerError, postLedgerEntryForUser } from "@/lib/ledger";
import { depositCode, orderCode, pickupCode, randomPin } from "@/lib/codes";
import { feeFor, formatMXN } from "@/lib/config";
import { unlockedListingWhere } from "@/lib/listings";
import type { NotificationInput } from "@/lib/notifications";
import type { Settings } from "@/lib/settings";
import { MP_MIN_CHARGE_CENTS, createPreference, paymentsEnabled } from "@/lib/payments/mercadopago";

type Tx = Prisma.TransactionClient;

const HOUR = 3600_000;

/** Puts the units of a listing on hold for a checkout. Throws when stock is not available anymore. */
export async function reserveListing(tx: Tx, listingId: string, quantity: number) {
  const reserved = await tx.listing.updateMany({
    where: { id: listingId, status: "ACTIVE", quantity: { gte: quantity }, ...unlockedListingWhere(new Date()) },
    data: { quantity: { decrement: quantity } },
  });
  if (reserved.count !== 1) throw new LedgerError("Una de las cartas ya no tiene stock suficiente.");
  await tx.listing.updateMany({ where: { id: listingId, quantity: 0 }, data: { status: "SOLD" } });
}

export async function restockListing(tx: Tx, listingId: string, quantity: number) {
  await tx.listing.update({ where: { id: listingId }, data: { quantity: { increment: quantity } } });
  await tx.listing.updateMany({ where: { id: listingId, status: "SOLD", quantity: { gt: 0 } }, data: { status: "ACTIVE" } });
}

export type CheckoutLine = { listingId: string; storeId: string; quantity: number; unitPriceCents: number; lineTotalCents?: number };

export function lineTotal(item: { unitPriceCents: number; quantity: number; lineTotalCents?: number | null }) {
  return item.lineTotalCents ?? item.unitPriceCents * item.quantity;
}

export type OpenCheckoutInput = {
  buyerId: string;
  lines: CheckoutLine[];
  walletAppliedCents: number;
  settings: Settings;
  description: string;
  source?: CheckoutSource;
  /** Stock was already moved out of the listings (auction lots, loot drops): do not reserve it again. */
  preReserved?: boolean;
  /** The buyer picks wallet or Mercado Pago afterwards (auction wins, loot claims): no payment record yet. */
  deferPayment?: boolean;
  expiresAt?: Date;
};

/**
 * Reserves stock, creates the checkout and holds the wallet portion. When the wallet covers the total the
 * checkout is finalized in the same transaction; otherwise a PENDING Mercado Pago payment record is created
 * (or none with `deferPayment`, settled later by settleCheckoutWithWallet / ensureCheckoutPayment).
 */
export async function openCheckout(tx: Tx, input: OpenCheckoutInput) {
  if (input.lines.length === 0) throw new LedgerError("No hay cartas para pagar.");
  const total = input.lines.reduce((s, l) => s + lineTotal(l), 0);
  const walletApplied = input.deferPayment ? 0 : Math.max(0, Math.min(input.walletAppliedCents, total));
  const external = total - walletApplied;
  if (!input.deferPayment && external > 0 && external < MP_MIN_CHARGE_CENTS) {
    throw new LedgerError(`El cargo mínimo con Mercado Pago es ${formatMXN(MP_MIN_CHARGE_CENTS)}. Usa más saldo o agrega más cartas.`);
  }

  if (!input.preReserved) for (const line of input.lines) await reserveListing(tx, line.listingId, line.quantity);
  const checkout = await tx.checkout.create({
    data: {
      buyerId: input.buyerId,
      source: input.source ?? "CART",
      totalCents: total,
      walletAppliedCents: walletApplied,
      externalCents: external,
      expiresAt: input.expiresAt ?? new Date(Date.now() + input.settings.checkoutTtlMinutes * 60_000),
      items: {
        create: input.lines.map((l) => ({
          listingId: l.listingId,
          storeId: l.storeId,
          quantity: l.quantity,
          unitPriceCents: l.unitPriceCents,
          lineTotalCents: l.lineTotalCents ?? null,
        })),
      },
    },
  });
  if (walletApplied > 0) {
    await postLedgerEntryForUser(tx, input.buyerId, {
      amountCents: -walletApplied,
      type: "ESCROW_HOLD",
      description: external > 0 ? `${input.description} (saldo aplicado, pendiente de pago)` : `${input.description} retenida en Escrow`,
      checkoutId: checkout.id,
    });
  }
  if (external === 0) {
    const outbox = await finalizeCheckout(tx, checkout.id, input.settings);
    return { checkoutId: checkout.id, paymentId: null as string | null, external, outbox };
  }
  if (input.deferPayment) return { checkoutId: checkout.id, paymentId: null as string | null, external, outbox: [] as NotificationInput[] };
  const payment = await tx.payment.create({ data: { userId: input.buyerId, purpose: "CHECKOUT", amountCents: external, checkoutId: checkout.id } });
  return { checkoutId: checkout.id, paymentId: payment.id as string | null, external, outbox: [] as NotificationInput[] };
}

/**
 * Turns a funded checkout into orders (one per item). Listings that belong to an official store's own
 * inventory are already at the counter, so those orders start READY_FOR_PICKUP without a deposit code.
 * Idempotent: only the first caller that moves the checkout from PENDING_PAYMENT to PAID creates orders.
 */
export async function finalizeCheckout(tx: Tx, checkoutId: string, settings: Settings): Promise<NotificationInput[]> {
  const claimed = await tx.checkout.updateMany({ where: { id: checkoutId, status: "PENDING_PAYMENT" }, data: { status: "PAID", paidAt: new Date() } });
  if (claimed.count !== 1) return [];
  const checkout = await tx.checkout.findUniqueOrThrow({
    where: { id: checkoutId },
    include: { buyer: true, items: { include: { listing: { include: { catalog: true, officialStore: { include: { staff: { select: { id: true } } } } } } } } },
  });
  const outbox: NotificationInput[] = [];
  const now = new Date();
  const pickupDeadlineAt = checkout.source === "LOOT" ? endOfLocalDay(now) : null;
  for (const item of checkout.items) {
    const amountCents = lineTotal(item);
    const official = item.listing.officialStore;
    const order = await tx.order.create({
      data: {
        code: orderCode(),
        listingId: item.listingId,
        quantity: item.quantity,
        buyerId: checkout.buyerId,
        sellerId: item.listing.sellerId,
        storeId: official?.id ?? item.storeId,
        checkoutId: checkout.id,
        amountCents,
        feeRateBps: settings.escrowFeeBps,
        feeCents: feeFor(amountCents, settings.escrowFeeBps),
        status: official ? "READY_FOR_PICKUP" : "ESCROW_HELD",
        depositCode: official ? null : depositCode(),
        pickupCode: pickupCode(),
        pickupPin: randomPin(),
        depositDueAt: official ? null : new Date(now.getTime() + settings.depositDeadlineHours * HOUR),
        depositedAt: official ? now : null,
        pickupDeadlineAt,
      },
    });
    if (pickupDeadlineAt) {
      outbox.push({
        userId: checkout.buyerId,
        event: "LOOT_PAID",
        title: "¡Loot asegurado! Tu pase QR está listo",
        body: `Recoge ${item.listing.catalog.name} hoy mismo en ${official?.name ?? "la tienda"} (válido hasta las 23:59). Muestra tu QR + PIN en mostrador.`,
        href: `/pedidos/${order.id}`,
        data: { orderCode: order.code },
      });
      for (const staff of official?.staff ?? []) {
        outbox.push({
          userId: staff.id,
          event: "STORE_ORDER_READY",
          title: "Loot pagado",
          body: `${checkout.buyer.name ?? "Un comprador"} pagó ${item.listing.catalog.name} del drop. Entrega hoy con PIN (pedido ${order.code}).`,
          href: "/store-dashboard/loot",
          data: { orderCode: order.code },
        });
      }
      continue;
    }
    if (official) {
      for (const staff of official.staff) {
        outbox.push({
          userId: staff.id,
          event: "STORE_ORDER_READY",
          title: "Venta de inventario de tienda",
          body: `${checkout.buyer.name ?? "Un comprador"} compró ${item.quantity}× ${item.listing.catalog.name}. Apártala en mostrador para entrega con PIN (pedido ${order.code}).`,
          href: "/store-dashboard",
          data: { orderCode: order.code },
        });
      }
      outbox.push({
        userId: checkout.buyerId,
        event: "ORDER_DEPOSITED",
        title: "Lista para recoger en tienda",
        body: `${item.listing.catalog.name} es inventario de ${official.name}: ya puedes recogerla con tu QR + PIN.`,
        href: `/pedidos/${order.id}`,
        data: { orderCode: order.code },
      });
    } else {
      outbox.push({
        userId: item.listing.sellerId,
        event: "ORDER_PAID",
        title: "¡Vendiste una carta!",
        body: `${checkout.buyer.name ?? "Un comprador"} pagó ${item.quantity}× ${item.listing.catalog.name} (${formatMXN(amountCents)}). Deposítala en tienda antes de ${settings.depositDeadlineHours} h.`,
        href: `/pedidos/${order.id}`,
        data: { orderCode: order.code },
      });
    }
  }
  if (checkout.source === "LOOT") {
    const paid = await tx.lootClaim.updateMany({ where: { checkoutId, status: "RESERVED" }, data: { status: "PAID", paidAt: now } });
    const claim = paid.count === 1 ? await tx.lootClaim.findUnique({ where: { checkoutId } }) : null;
    if (claim) await tx.lootItem.update({ where: { id: claim.itemId }, data: { soldQuantity: { increment: 1 } } });
    return outbox;
  }
  if (checkout.source === "AUCTION") {
    await tx.auction.updateMany({ where: { checkoutId, status: "ENDED" }, data: { status: "SETTLED", version: { increment: 1 } } });
  }
  outbox.push({
    userId: checkout.buyerId,
    event: "ORDER_PAID",
    title: "Pago confirmado",
    body: `Tu compra de ${formatMXN(checkout.totalCents)} quedó protegida en Escrow. Te avisaremos cuando cada carta esté lista en tienda.`,
    href: "/pedidos",
  });
  return outbox;
}

/**
 * Releases reserved stock and refunds the wallet portion of a checkout that will not be paid.
 * Loot claims give the unit back to the drop (or to the store listing once the drop is over);
 * unpaid auction wins return the lot to the seller's listings and close the auction.
 */
export async function releaseCheckout(tx: Tx, checkoutId: string, status: "EXPIRED" | "CANCELLED") {
  const claimed = await tx.checkout.updateMany({ where: { id: checkoutId, status: "PENDING_PAYMENT" }, data: { status } });
  if (claimed.count !== 1) return false;
  const checkout = await tx.checkout.findUniqueOrThrow({ where: { id: checkoutId }, include: { items: true } });
  if (checkout.source === "LOOT") {
    const ref = await tx.lootClaim.findUnique({ where: { checkoutId }, select: { itemId: true } });
    if (ref) await tx.$queryRaw`SELECT id FROM "loot_items" WHERE id = ${ref.itemId} FOR UPDATE`;
    const claim = ref ? await tx.lootClaim.findUnique({ where: { checkoutId }, include: { item: true } }) : null;
    if (claim) {
      await tx.lootClaim.updateMany({ where: { id: claim.id, status: "RESERVED" }, data: { status: status === "EXPIRED" ? "EXPIRED" : "CANCELLED" } });
      if (claim.item.returnedAt) {
        await restockListing(tx, claim.item.listingId, 1);
        await tx.lootItem.update({ where: { id: claim.itemId }, data: { claimedQuantity: { decrement: 1 }, totalQuantity: { decrement: 1 } } });
      } else {
        await tx.lootItem.update({ where: { id: claim.itemId }, data: { claimedQuantity: { decrement: 1 } } });
      }
    }
  } else {
    for (const item of checkout.items) await restockListing(tx, item.listingId, item.quantity);
  }
  if (checkout.source === "AUCTION") {
    await tx.auction.updateMany({
      where: { checkoutId, status: "ENDED" },
      data: { status: "CANCELLED", closedReason: "El ganador no pagó a tiempo", version: { increment: 1 } },
    });
  }
  if (checkout.walletAppliedCents > 0) {
    await postLedgerEntryForUser(tx, checkout.buyerId, {
      amountCents: checkout.walletAppliedCents,
      type: "ESCROW_REFUND",
      description: status === "EXPIRED" ? "Checkout expirado: saldo devuelto" : "Checkout cancelado: saldo devuelto",
      checkoutId,
    });
  }
  await tx.payment.updateMany({ where: { checkoutId, status: "PENDING" }, data: { status: "CANCELLED" } });
  return true;
}

/**
 * Returns a Mercado Pago URL for the external portion of a pending checkout, creating the preference on
 * first use. Safe to call repeatedly.
 */
export async function ensureCheckoutPayment(checkoutId: string, buyer: { id: string; email: string | null }, title: string) {
  const checkout = await db.checkout.findFirst({ where: { id: checkoutId, buyerId: buyer.id }, include: { payment: true } });
  if (!checkout) throw new LedgerError("Checkout no encontrado.");
  if (checkout.status !== "PENDING_PAYMENT") throw new LedgerError("Esta compra ya no está pendiente de pago.");
  if (checkout.expiresAt <= new Date()) throw new LedgerError("El apartado de esta compra expiró.");
  if (!paymentsEnabled()) throw new LedgerError("Los pagos con tarjeta no están disponibles en este momento.");
  let payment = checkout.payment;
  if (!payment) payment = await db.payment.create({ data: { userId: buyer.id, purpose: "CHECKOUT", amountCents: checkout.externalCents, checkoutId: checkout.id } });
  if (payment.status !== "PENDING") throw new LedgerError("El pago de esta compra ya fue procesado.");
  if (payment.initPoint) return { paymentId: payment.id, initPoint: payment.initPoint };
  if (checkout.externalCents < MP_MIN_CHARGE_CENTS) throw new LedgerError(`El cargo mínimo con Mercado Pago es ${formatMXN(MP_MIN_CHARGE_CENTS)}. Paga con tu saldo.`);
  const pref = await createPreference({ paymentId: payment.id, title, amountCents: checkout.externalCents, payerEmail: buyer.email, expiresAt: checkout.expiresAt });
  await db.payment.update({ where: { id: payment.id }, data: { preferenceId: pref.preferenceId, initPoint: pref.initPoint } });
  return { paymentId: payment.id, initPoint: pref.initPoint };
}

/** Pays the whole pending amount of a checkout with the buyer's wallet and finalizes it. */
export async function settleCheckoutWithWallet(tx: Tx, checkoutId: string, buyerId: string, settings: Settings) {
  await tx.$queryRaw`SELECT id FROM "checkouts" WHERE id = ${checkoutId} FOR UPDATE`;
  const checkout = await tx.checkout.findFirst({ where: { id: checkoutId, buyerId } });
  if (!checkout) throw new LedgerError("Checkout no encontrado.");
  if (checkout.status !== "PENDING_PAYMENT") throw new LedgerError("Esta compra ya no está pendiente de pago.");
  if (checkout.expiresAt <= new Date()) throw new LedgerError("El plazo para pagar esta compra ya venció.");
  const remaining = checkout.totalCents - checkout.walletAppliedCents;
  if (remaining > 0) {
    await postLedgerEntryForUser(tx, buyerId, { amountCents: -remaining, type: "ESCROW_HOLD", description: "Pago con saldo retenido en Escrow", checkoutId });
  }
  await tx.checkout.update({ where: { id: checkoutId }, data: { walletAppliedCents: checkout.totalCents, externalCents: 0 } });
  await tx.payment.updateMany({ where: { checkoutId, status: "PENDING" }, data: { status: "CANCELLED", externalStatus: "settled_with_wallet" } });
  return finalizeCheckout(tx, checkoutId, settings);
}

const MONTERREY_TZ = "America/Monterrey";

/** 23:59:59.999 of the current calendar day in Monterrey, as an absolute instant. */
export function endOfLocalDay(now = new Date()) {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: MONTERREY_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const zone = new Intl.DateTimeFormat("en-US", { timeZone: MONTERREY_TZ, timeZoneName: "longOffset" }).formatToParts(now).find((p) => p.type === "timeZoneName")?.value ?? "GMT-06:00";
  const offset = zone === "GMT" ? "Z" : zone.replace("GMT", "");
  return new Date(`${ymd}T23:59:59.999${offset}`);
}
