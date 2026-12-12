import "server-only";
import type { Prisma } from "@/generated/prisma/client";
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

/**
 * Reserves stock, creates the checkout and holds the wallet portion. When the wallet covers the total the
 * checkout is finalized in the same transaction; otherwise a PENDING Mercado Pago payment record is created.
 */
export async function openCheckout(
  tx: Tx,
  input: { buyerId: string; lines: CheckoutLine[]; walletAppliedCents: number; settings: Settings; description: string },
) {
  if (input.lines.length === 0) throw new LedgerError("No hay cartas para pagar.");
  const total = input.lines.reduce((s, l) => s + lineTotal(l), 0);
  const walletApplied = Math.max(0, Math.min(input.walletAppliedCents, total));
  const external = total - walletApplied;
  if (external > 0 && external < MP_MIN_CHARGE_CENTS) {
    throw new LedgerError(`El cargo mínimo con Mercado Pago es ${formatMXN(MP_MIN_CHARGE_CENTS)}. Usa más saldo o agrega más cartas.`);
  }

  for (const line of input.lines) await reserveListing(tx, line.listingId, line.quantity);
  const checkout = await tx.checkout.create({
    data: {
      buyerId: input.buyerId,
      totalCents: total,
      walletAppliedCents: walletApplied,
      externalCents: external,
      expiresAt: new Date(Date.now() + input.settings.checkoutTtlMinutes * 60_000),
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
      },
    });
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
  outbox.push({
    userId: checkout.buyerId,
    event: "ORDER_PAID",
    title: "Pago confirmado",
    body: `Tu compra de ${formatMXN(checkout.totalCents)} quedó protegida en Escrow. Te avisaremos cuando cada carta esté lista en tienda.`,
    href: "/pedidos",
  });
  return outbox;
}

/** Releases reserved stock and refunds the wallet portion of a checkout that will not be paid. */
export async function releaseCheckout(tx: Tx, checkoutId: string, status: "EXPIRED" | "CANCELLED") {
  const claimed = await tx.checkout.updateMany({ where: { id: checkoutId, status: "PENDING_PAYMENT" }, data: { status } });
  if (claimed.count !== 1) return false;
  const checkout = await tx.checkout.findUniqueOrThrow({ where: { id: checkoutId }, include: { items: true } });
  for (const item of checkout.items) await restockListing(tx, item.listingId, item.quantity);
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
  const pref = await createPreference({ paymentId: payment.id, title, amountCents: checkout.externalCents, payerEmail: buyer.email, expiresAt: checkout.expiresAt });
  await db.payment.update({ where: { id: payment.id }, data: { preferenceId: pref.preferenceId, initPoint: pref.initPoint } });
  return { paymentId: payment.id, initPoint: pref.initPoint };
}
