import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { LedgerError, postLedgerEntryForUser } from "@/lib/ledger";
import { depositCode, orderCode, pickupCode, randomPin } from "@/lib/codes";
import { feeFor, formatMXN } from "@/lib/config";
import { unlockedListingWhere } from "@/lib/listings";
import type { NotificationInput } from "@/lib/notifications";
import type { Settings } from "@/lib/settings";

type Tx = Prisma.TransactionClient;

const HOUR = 3600_000;

/** Puts the units of a listing on hold for a checkout. Throws when stock is not available anymore. */
export async function reserveListing(tx: Tx, listingId: string, quantity: number) {
  const reserved = await tx.listing.updateMany({
    where: { id: listingId, status: "ACTIVE", quantity: { gte: quantity }, ...unlockedListingWhere(new Date()) },
    data: { quantity: { decrement: quantity } },
  });
  if (reserved.count !== 1) throw new LedgerError("Una de las cartas ya no tiene stock suficiente. Revisa tu carrito.");
  await tx.listing.updateMany({ where: { id: listingId, quantity: 0 }, data: { status: "SOLD" } });
}

export async function restockListing(tx: Tx, listingId: string, quantity: number) {
  await tx.listing.update({ where: { id: listingId }, data: { quantity: { increment: quantity } } });
  await tx.listing.updateMany({ where: { id: listingId, status: "SOLD", quantity: { gt: 0 } }, data: { status: "ACTIVE" } });
}

/**
 * Turns a funded checkout into escrow orders (one per item). Idempotent: only the first caller
 * that moves the checkout from PENDING_PAYMENT to PAID creates orders.
 */
export async function finalizeCheckout(tx: Tx, checkoutId: string, settings: Settings): Promise<NotificationInput[]> {
  const claimed = await tx.checkout.updateMany({ where: { id: checkoutId, status: "PENDING_PAYMENT" }, data: { status: "PAID", paidAt: new Date() } });
  if (claimed.count !== 1) return [];
  const checkout = await tx.checkout.findUniqueOrThrow({
    where: { id: checkoutId },
    include: { buyer: true, items: { include: { listing: { include: { catalog: true } } } } },
  });
  const outbox: NotificationInput[] = [];
  const now = Date.now();
  for (const item of checkout.items) {
    const amountCents = item.unitPriceCents * item.quantity;
    const order = await tx.order.create({
      data: {
        code: orderCode(),
        listingId: item.listingId,
        quantity: item.quantity,
        buyerId: checkout.buyerId,
        sellerId: item.listing.sellerId,
        storeId: item.storeId,
        checkoutId: checkout.id,
        amountCents,
        feeRateBps: settings.escrowFeeBps,
        feeCents: feeFor(amountCents, settings.escrowFeeBps),
        status: "ESCROW_HELD",
        depositCode: depositCode(),
        pickupCode: pickupCode(),
        pickupPin: randomPin(),
        depositDueAt: new Date(now + settings.depositDeadlineHours * HOUR),
      },
    });
    outbox.push({
      userId: item.listing.sellerId,
      event: "ORDER_PAID",
      title: "¡Vendiste una carta!",
      body: `${checkout.buyer.name ?? "Un comprador"} pagó ${item.quantity}× ${item.listing.catalog.name} (${formatMXN(amountCents)}). Deposítala en tienda antes de ${settings.depositDeadlineHours} h.`,
      href: `/pedidos/${order.id}`,
      data: { orderCode: order.code },
    });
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
