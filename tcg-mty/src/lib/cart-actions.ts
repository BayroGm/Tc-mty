"use server";

import { refresh } from "next/cache";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { LedgerError, postLedgerEntryForUser } from "@/lib/ledger";
import { finalizeCheckout, releaseCheckout, reserveListing } from "@/lib/checkout";
import { unlockedListingWhere } from "@/lib/listings";
import { notifications, type NotificationInput } from "@/lib/notifications";
import { MP_MIN_CHARGE_CENTS, createPreference, paymentsEnabled } from "@/lib/payments/mercadopago";
import { formatMXN } from "@/lib/config";

export type CartResult = { ok: boolean; message: string; redirectUrl?: string };

async function availableListing(listingId: string, userId: string) {
  const listing = await db.listing.findFirst({
    where: { id: listingId, status: "ACTIVE", quantity: { gt: 0 }, ...unlockedListingWhere(new Date()) },
    include: { seller: { select: { suspendedAt: true } } },
  });
  if (!listing || listing.seller.suspendedAt) return { error: "Esta carta ya no está disponible." } as const;
  if (listing.sellerId === userId) return { error: "No puedes comprar tus propias publicaciones." } as const;
  return { listing } as const;
}

export async function addToCart(listingId: string, quantity = 1): Promise<CartResult> {
  const user = await getCurrentUser();
  const found = await availableListing(listingId, user.id);
  if ("error" in found) return { ok: false, message: found.error ?? "No disponible." };
  const existing = await db.cartItem.findUnique({ where: { userId_listingId: { userId: user.id, listingId } } });
  const wanted = Math.min((existing?.quantity ?? 0) + Math.max(1, Math.floor(quantity)), found.listing.quantity);
  await db.cartItem.upsert({
    where: { userId_listingId: { userId: user.id, listingId } },
    create: { userId: user.id, listingId, quantity: wanted },
    update: { quantity: wanted },
  });
  refresh();
  return { ok: true, message: "Agregada al carrito." };
}

export async function addManyToCart(items: { listingId: string; quantity: number }[]): Promise<CartResult & { added: number; skipped: number }> {
  const user = await getCurrentUser();
  let added = 0;
  let skipped = 0;
  for (const item of items.slice(0, 200)) {
    const found = await availableListing(item.listingId, user.id);
    if ("error" in found) {
      skipped += item.quantity;
      continue;
    }
    const existing = await db.cartItem.findUnique({ where: { userId_listingId: { userId: user.id, listingId: item.listingId } } });
    const wanted = Math.min((existing?.quantity ?? 0) + Math.max(1, Math.floor(item.quantity)), found.listing.quantity);
    added += wanted - (existing?.quantity ?? 0);
    skipped += Math.max(0, item.quantity - (wanted - (existing?.quantity ?? 0)));
    await db.cartItem.upsert({
      where: { userId_listingId: { userId: user.id, listingId: item.listingId } },
      create: { userId: user.id, listingId: item.listingId, quantity: wanted },
      update: { quantity: wanted },
    });
  }
  refresh();
  return { ok: added > 0, message: added ? `${added} cartas agregadas al carrito.` : "No se pudo agregar ninguna carta.", added, skipped };
}

export async function updateCartQuantity(cartItemId: string, quantity: number): Promise<CartResult> {
  const user = await getCurrentUser();
  const item = await db.cartItem.findFirst({ where: { id: cartItemId, userId: user.id }, include: { listing: true } });
  if (!item) return { ok: false, message: "Artículo no encontrado." };
  if (quantity <= 0) {
    await db.cartItem.delete({ where: { id: item.id } });
  } else {
    await db.cartItem.update({ where: { id: item.id }, data: { quantity: Math.min(Math.floor(quantity), item.listing.quantity) } });
  }
  refresh();
  return { ok: true, message: "Carrito actualizado." };
}

export async function startCheckout(input: { useWallet: boolean }): Promise<CartResult> {
  const user = await getCurrentUser();
  const settings = await getSettings();
  const cart = await db.cartItem.findMany({ where: { userId: user.id }, include: { listing: { include: { catalog: true } } } });
  if (cart.length === 0) return { ok: false, message: "Tu carrito está vacío." };

  const now = new Date();
  for (const item of cart) {
    if (item.listing.sellerId === user.id) return { ok: false, message: `No puedes comprar tu propia publicación (${item.listing.catalog.name}).` };
  }
  const total = cart.reduce((s, i) => s + i.listing.priceCents * i.quantity, 0);
  const balance = user.wallet?.balanceCents ?? 0;
  const walletApplied = input.useWallet ? Math.min(balance, total) : 0;
  const external = total - walletApplied;
  if (external > 0 && !paymentsEnabled()) return { ok: false, message: "Los pagos con tarjeta no están disponibles en este momento. Usa tu saldo o intenta más tarde." };
  if (external > 0 && external < MP_MIN_CHARGE_CENTS) {
    return { ok: false, message: `El cargo mínimo con Mercado Pago es ${formatMXN(MP_MIN_CHARGE_CENTS)}. Usa más saldo o agrega más cartas.` };
  }

  let checkoutId: string;
  let paymentId: string | null = null;
  const outbox: NotificationInput[] = [];
  try {
    ({ checkoutId, paymentId } = await db.$transaction(async (tx) => {
      for (const item of cart) await reserveListing(tx, item.listingId, item.quantity);
      const checkout = await tx.checkout.create({
        data: {
          buyerId: user.id,
          totalCents: total,
          walletAppliedCents: walletApplied,
          externalCents: external,
          expiresAt: new Date(now.getTime() + settings.checkoutTtlMinutes * 60_000),
          items: {
            create: cart.map((i) => ({ listingId: i.listingId, storeId: i.listing.preferredStoreId, quantity: i.quantity, unitPriceCents: i.listing.priceCents })),
          },
        },
      });
      if (walletApplied > 0) {
        await postLedgerEntryForUser(tx, user.id, {
          amountCents: -walletApplied,
          type: "ESCROW_HOLD",
          description: external > 0 ? "Saldo aplicado a compra (pendiente de pago)" : "Compra retenida en Escrow",
          checkoutId: checkout.id,
        });
      }
      await tx.cartItem.deleteMany({ where: { userId: user.id, listingId: { in: cart.map((i) => i.listingId) } } });
      if (external === 0) {
        outbox.push(...(await finalizeCheckout(tx, checkout.id, settings)));
        return { checkoutId: checkout.id, paymentId: null };
      }
      const payment = await tx.payment.create({ data: { userId: user.id, purpose: "CHECKOUT", amountCents: external, checkoutId: checkout.id } });
      return { checkoutId: checkout.id, paymentId: payment.id };
    }));
  } catch (error) {
    if (error instanceof LedgerError) return { ok: false, message: error.message };
    throw error;
  }

  if (!paymentId) {
    await notifications.notify(outbox);
    refresh();
    return { ok: true, message: "Compra pagada con tu saldo.", redirectUrl: "/pedidos?nueva=1" };
  }

  try {
    const checkout = await db.checkout.findUniqueOrThrow({ where: { id: checkoutId } });
    const pref = await createPreference({
      paymentId,
      title: `TCG MTY · Compra de ${cart.reduce((s, i) => s + i.quantity, 0)} cartas`,
      amountCents: external,
      payerEmail: user.email,
      expiresAt: checkout.expiresAt,
    });
    await db.payment.update({ where: { id: paymentId }, data: { preferenceId: pref.preferenceId, initPoint: pref.initPoint } });
    return { ok: true, message: "Redirigiendo a Mercado Pago…", redirectUrl: pref.initPoint };
  } catch (error) {
    await db.$transaction((tx) => releaseCheckout(tx, checkoutId, "CANCELLED"));
    console.error("[checkout] preference error", error);
    return { ok: false, message: "No pudimos iniciar el pago con Mercado Pago. Tu saldo y las cartas se liberaron; intenta de nuevo." };
  }
}

export async function cancelPendingCheckout(checkoutId: string): Promise<CartResult> {
  const user = await getCurrentUser();
  const checkout = await db.checkout.findFirst({ where: { id: checkoutId, buyerId: user.id } });
  if (!checkout) return { ok: false, message: "Checkout no encontrado." };
  const released = await db.$transaction((tx) => releaseCheckout(tx, checkoutId, "CANCELLED"));
  refresh();
  return released ? { ok: true, message: "Compra cancelada. Liberamos las cartas y tu saldo." } : { ok: false, message: "Esta compra ya no se puede cancelar." };
}

export async function startTopUp(amountPesos: number): Promise<CartResult> {
  const user = await getCurrentUser();
  const settings = await getSettings();
  if (!paymentsEnabled()) return { ok: false, message: "Las recargas no están disponibles en este momento." };
  const amountCents = Math.round(amountPesos * 100);
  if (!(amountCents >= Math.max(settings.minTopUpCents, MP_MIN_CHARGE_CENTS)) || amountCents > 5_000_000) {
    return { ok: false, message: `La recarga debe ser entre ${formatMXN(Math.max(settings.minTopUpCents, MP_MIN_CHARGE_CENTS))} y $50,000.` };
  }
  const payment = await db.payment.create({ data: { userId: user.id, purpose: "TOP_UP", amountCents } });
  try {
    const pref = await createPreference({
      paymentId: payment.id,
      title: `TCG MTY · Recarga de Wallet ${formatMXN(amountCents)}`,
      amountCents,
      payerEmail: user.email,
      expiresAt: new Date(Date.now() + 72 * 3600_000),
    });
    await db.payment.update({ where: { id: payment.id }, data: { preferenceId: pref.preferenceId, initPoint: pref.initPoint } });
    return { ok: true, message: "Redirigiendo a Mercado Pago…", redirectUrl: pref.initPoint };
  } catch (error) {
    await db.payment.update({ where: { id: payment.id }, data: { status: "CANCELLED" } });
    console.error("[top-up] preference error", error);
    return { ok: false, message: "No pudimos iniciar la recarga con Mercado Pago. Intenta de nuevo." };
  }
}
