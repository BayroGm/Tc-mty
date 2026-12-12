"use server";

import { redirect } from "next/navigation";
import { refresh, revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { COUNTER_ROLES, SELLER_ROLES, getCurrentUser, hasRole } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { LedgerError, postLedgerEntryForUser } from "@/lib/ledger";
import { catalogPrintings } from "@/lib/catalog";
import { referenceUsdCents, unlockedListingWhere } from "@/lib/listings";
import { notifications, type NotificationInput } from "@/lib/notifications";
import { withholdingFor } from "@/lib/tax";
import { CONDITIONS, FINISHES, GAMES, LANGUAGES, feeFor, formatMXN, indexedPriceCents, type GameId } from "@/lib/config";
import { binderCode, orderCode, parseScannedCode } from "@/lib/codes";

export type ActionResult = { ok: boolean; message: string; orderId?: string };

function failure(error: unknown): ActionResult {
  if (error instanceof LedgerError) return { ok: false, message: error.message };
  if (error instanceof Error && error.message.includes("LEDGER_")) return { ok: false, message: "El ledger rechazó el movimiento por inconsistencia de saldo." };
  throw error;
}

/* ---------------- Notifications ---------------- */

export async function markNotificationsRead() {
  const user = await getCurrentUser();
  await db.notification.updateMany({ where: { userId: user.id, readAt: null }, data: { readAt: new Date() } });
  refresh();
}

/* ---------------- Listings ---------------- */

export async function createListing(input: {
  game: string;
  externalId: string;
  name: string;
  language: string;
  condition: string;
  finish: string;
  pricingMode: string;
  pricePesos: number;
  indexPct: number;
  quantity: number;
  storeId: string;
  notes: string;
}): Promise<ActionResult> {
  const user = await getCurrentUser();
  if (!hasRole(user, SELLER_ROLES)) return { ok: false, message: "Activa tu cuenta de vendedor en tu perfil para publicar." };
  const settings = await getSettings();
  if (!GAMES.includes(input.game as GameId)) return { ok: false, message: "Juego inválido." };
  if (!LANGUAGES.includes(input.language as never)) return { ok: false, message: "Idioma inválido." };
  if (!CONDITIONS.includes(input.condition as never)) return { ok: false, message: "Condición inválida." };
  if (!FINISHES.includes(input.finish as never)) return { ok: false, message: "Acabado inválido." };
  const store = await db.store.findFirst({ where: { id: input.storeId, active: true } });
  if (!store) return { ok: false, message: "Selecciona una tienda de entrega." };

  let candidates;
  try {
    candidates = await catalogPrintings(input.game as GameId, input.name);
  } catch {
    return { ok: false, message: "No se pudo verificar la carta con el proveedor del catálogo. Intenta de nuevo." };
  }
  const candidate = candidates.find((c) => c.externalId === input.externalId);
  if (!candidate) return { ok: false, message: "No encontramos esa impresión en el catálogo." };
  if (!candidate.finishes.includes(input.finish as "NORMAL" | "FOIL")) return { ok: false, message: "Esa impresión no existe con ese acabado." };

  const { finishes: _finishes, ...catalogData } = candidate;
  void _finishes;
  const catalog = await db.cardCatalog.upsert({
    where: { game_externalId: { game: candidate.game, externalId: candidate.externalId } },
    create: catalogData,
    update: {
      name: candidate.name,
      setCode: candidate.setCode,
      setName: candidate.setName,
      collectorNumber: candidate.collectorNumber,
      rarity: candidate.rarity,
      imageUrl: candidate.imageUrl,
      refPriceUsdCents: candidate.refPriceUsdCents,
      refPriceFoilUsdCents: candidate.refPriceFoilUsdCents,
      metadata: candidate.metadata,
    },
  });

  let priceCents: number;
  const indexPct = Math.round(input.indexPct);
  if (input.pricingMode === "INDEXED_USD") {
    const ref = referenceUsdCents(catalog, input.finish);
    if (!ref) return { ok: false, message: "Esta impresión no tiene precio USD de referencia; usa precio fijo en MXN." };
    if (!(indexPct >= 50 && indexPct <= 200)) return { ok: false, message: "El índice debe estar entre 50% y 200%." };
    priceCents = indexedPriceCents(ref, settings.usdToMxnRate, indexPct);
  } else {
    if (!(input.pricePesos >= 5 && input.pricePesos <= 1_000_000)) return { ok: false, message: "El precio debe estar entre $5 y $1,000,000 MXN." };
    priceCents = Math.round(input.pricePesos * 100);
  }

  const listing = await db.listing.create({
    data: {
      sellerId: user.id,
      catalogId: catalog.id,
      language: input.language as "EN" | "ES" | "JP",
      condition: input.condition as "NM" | "LP" | "MP" | "HP",
      finish: input.finish as "NORMAL" | "FOIL",
      pricingMode: input.pricingMode === "INDEXED_USD" ? "INDEXED_USD" : "FIXED_MXN",
      indexPct: input.pricingMode === "INDEXED_USD" ? indexPct : 100,
      priceCents,
      quantity: Math.min(Math.max(Math.floor(input.quantity) || 1, 1), 99),
      notes: input.notes.trim().slice(0, 240) || null,
      preferredStoreId: store.id,
    },
  });
  revalidatePath("/", "layout");
  redirect(`/carta/${listing.id}?publicada=1`);
}

export async function setListingPaused(listingId: string, paused: boolean): Promise<ActionResult> {
  const user = await getCurrentUser();
  const updated = await db.listing.updateMany({
    where: { id: listingId, sellerId: user.id, status: paused ? "ACTIVE" : "PAUSED" },
    data: { status: paused ? "PAUSED" : "ACTIVE" },
  });
  if (updated.count !== 1) return { ok: false, message: "No se pudo actualizar la publicación." };
  refresh();
  return { ok: true, message: paused ? "Publicación pausada." : "Publicación reactivada." };
}

/* ---------------- Counter (store staff) ---------------- */

async function counterUser() {
  const user = await getCurrentUser();
  if (!hasRole(user, COUNTER_ROLES)) return { user, error: "Solo el staff de tienda o el Super Admin pueden usar el mostrador." };
  if (user.role === "STORE_STAFF" && !user.storeId) return { user, error: "Tu cuenta de staff no está vinculada a ninguna tienda." };
  return { user, error: null as string | null };
}

export async function lookupCounterCode(raw: string) {
  const { user, error } = await counterUser();
  if (error) return { ok: false as const, message: error };
  const code = parseScannedCode(raw);
  const order = await db.order.findFirst({
    where: { OR: [{ depositCode: code }, { pickupCode: code }, { code }] },
    include: { listing: { include: { catalog: true } }, buyer: true, seller: true, store: true },
  });
  if (!order) return { ok: false as const, message: `No se encontró ningún pedido con el código ${code}.` };
  if (user.role === "STORE_STAFF" && order.storeId !== user.storeId) {
    return { ok: false as const, message: `El pedido ${order.code} se entrega en ${order.store?.name}, no en esta tienda.` };
  }
  const kind = order.depositCode === code ? "DEPOSIT" : order.pickupCode === code ? "PICKUP" : order.status === "ESCROW_HELD" ? "DEPOSIT" : "PICKUP";
  return {
    ok: true as const,
    kind,
    order: {
      id: order.id,
      code: order.code,
      status: order.status,
      releaseReason: order.releaseReason,
      pickedUp: Boolean(order.pickedUpAt),
      quantity: order.quantity,
      game: order.listing.catalog.game,
      cardName: order.listing.catalog.name,
      setName: order.listing.catalog.setName,
      imageUrl: order.listing.catalog.imageUrl,
      condition: order.listing.condition,
      finish: order.listing.finish,
      language: order.listing.language,
      amountCents: order.amountCents,
      feeCents: order.feeCents,
      feeRateBps: order.feeRateBps,
      buyerName: order.buyer.name ?? order.buyer.email ?? "Comprador",
      sellerName: order.seller.name ?? order.seller.email ?? "Vendedor",
      storeName: order.store?.name ?? "",
    },
  };
}

export async function confirmDeposit(orderId: string): Promise<ActionResult> {
  const { user, error } = await counterUser();
  if (error) return { ok: false, message: error };
  const order = await db.order.findUnique({ where: { id: orderId }, include: { listing: { include: { catalog: true } }, store: true } });
  if (!order) return { ok: false, message: "Pedido no encontrado." };
  if (user.role === "STORE_STAFF" && order.storeId !== user.storeId) return { ok: false, message: "Este pedido pertenece a otra tienda." };
  const claimed = await db.order.updateMany({ where: { id: order.id, status: "ESCROW_HELD" }, data: { status: "READY_FOR_PICKUP", depositedAt: new Date() } });
  if (claimed.count !== 1) return { ok: false, message: "Este pedido ya no está esperando depósito." };
  await notifications.notify([
    {
      userId: order.buyerId,
      event: "ORDER_DEPOSITED",
      title: "¡Tu carta está lista para recoger!",
      body: `${order.listing.catalog.name} ya está en ${order.store?.name}. Lleva tu QR de retiro y tu PIN.`,
      href: `/pedidos/${order.id}`,
      data: { orderCode: order.code },
    },
  ]);
  refresh();
  return { ok: true, message: `${order.listing.catalog.name} recibida. Pedido ${order.code} listo para recoger.` };
}

export async function confirmPickup(orderId: string, pin: string): Promise<ActionResult> {
  const { user, error } = await counterUser();
  if (error) return { ok: false, message: error };
  const settings = await getSettings();
  const outbox: NotificationInput[] = [];
  try {
    const message = await db.$transaction(async (tx) => {
      const order = await tx.order.findUnique({ where: { id: orderId }, include: { listing: { include: { catalog: true } }, seller: true } });
      if (!order) throw new LedgerError("Pedido no encontrado.");
      if (user.role === "STORE_STAFF" && order.storeId !== user.storeId) throw new LedgerError("Este pedido pertenece a otra tienda.");
      if (order.status === "ESCROW_HELD") throw new LedgerError("El vendedor aún no deposita la carta en tienda.");
      if (order.pickedUpAt) throw new LedgerError("Esta carta ya fue entregada.");
      if (order.pickupPin !== pin.trim()) throw new LedgerError("PIN incorrecto. Pide al comprador su PIN de 4 dígitos.");

      if (order.status === "COMPLETED" && order.releaseReason === "AUTO_EXPIRY") {
        await tx.order.update({ where: { id: order.id }, data: { pickedUpAt: new Date() } });
        return "Carta entregada. El pago ya se había liberado al vendedor por vencimiento.";
      }
      if (order.status !== "READY_FOR_PICKUP") throw new LedgerError("Este pedido ya fue cerrado.");

      const tax = withholdingFor(order.amountCents, order.seller, settings);
      const claimed = await tx.order.updateMany({
        where: { id: order.id, status: "READY_FOR_PICKUP" },
        data: { status: "COMPLETED", releaseReason: "PICKUP_PIN", completedAt: new Date(), pickedUpAt: new Date(), taxWithheldCents: tax.totalCents },
      });
      if (claimed.count !== 1) throw new LedgerError("Este pedido ya fue cerrado.");
      const payout = order.amountCents - order.feeCents - tax.totalCents;
      await postLedgerEntryForUser(tx, order.sellerId, {
        amountCents: payout,
        type: "SALE_PAYOUT",
        description: `Venta ${order.listing.catalog.name} liberada (−${order.feeRateBps / 100}% comisión${tax.totalCents ? `, −${formatMXN(tax.totalCents)} retención` : ""})`,
        orderId: order.id,
        taxWithheldCents: tax.totalCents,
      });
      outbox.push({
        userId: order.sellerId,
        event: "ORDER_COMPLETED",
        title: "Pago liberado a tu Wallet",
        body: `El comprador recogió ${order.listing.catalog.name}. Recibiste ${formatMXN(payout)}.`,
        href: `/pedidos/${order.id}`,
        data: { orderCode: order.code },
      });
      return "Entrega completada. Se liberaron fondos al vendedor.";
    });
    await notifications.notify(outbox);
    refresh();
    return { ok: true, message };
  } catch (error) {
    return failure(error);
  }
}

export async function cancelOrder(orderId: string): Promise<ActionResult> {
  const user = await getCurrentUser();
  try {
    const order = await db.$transaction(async (tx) => {
      const o = await tx.order.findUnique({ where: { id: orderId }, include: { listing: { include: { catalog: true } } } });
      if (!o) throw new LedgerError("Pedido no encontrado.");
      const allowed = user.role === "SUPER_ADMIN" || (o.buyerId === user.id && o.status === "ESCROW_HELD");
      if (!allowed) throw new LedgerError("No puedes cancelar este pedido.");
      const claimed = await tx.order.updateMany({
        where: { id: o.id, status: { in: ["ESCROW_HELD", "READY_FOR_PICKUP"] } },
        data: { status: "CANCELLED", cancelReason: user.role === "SUPER_ADMIN" ? "Cancelado por administración" : "Cancelado por el comprador" },
      });
      if (claimed.count !== 1) throw new LedgerError("El pedido ya está cerrado.");
      await tx.listing.update({ where: { id: o.listingId }, data: { quantity: { increment: o.quantity } } });
      await tx.listing.updateMany({ where: { id: o.listingId, status: "SOLD" }, data: { status: "ACTIVE" } });
      await postLedgerEntryForUser(tx, o.buyerId, { amountCents: o.amountCents, type: "ESCROW_REFUND", description: `Reembolso Escrow ${o.listing.catalog.name}`, orderId: o.id });
      return o;
    });
    await notifications.notify([
      {
        userId: order.sellerId,
        event: "ORDER_CANCELLED",
        title: "Pedido cancelado",
        body: `La compra de ${order.listing.catalog.name} se canceló. Tu publicación volvió a estar activa.`,
        href: `/pedidos/${order.id}`,
      },
    ]);
    refresh();
    return { ok: true, message: "Pedido cancelado. El Escrow se reembolsó a la Wallet del comprador." };
  } catch (error) {
    return failure(error);
  }
}

/* ---------------- QR Checkout (carpeta presencial) ---------------- */

export async function createQrCheckout(listingIds: string[]): Promise<ActionResult> {
  const user = await getCurrentUser();
  if (!hasRole(user, SELLER_ROLES)) return { ok: false, message: "Activa tu cuenta de vendedor para usar la carpeta." };
  const settings = await getSettings();
  const now = new Date();
  let code: string;
  try {
    code = await db.$transaction(async (tx) => {
      const listings = await tx.listing.findMany({
        where: { id: { in: listingIds }, sellerId: user.id, status: "ACTIVE", quantity: { gt: 0 }, ...unlockedListingWhere(now) },
      });
      if (listings.length === 0) throw new LedgerError("Selecciona al menos una carta disponible (no apartada en otro QR).");
      const subtotal = listings.reduce((s, l) => s + l.priceCents, 0);
      const checkout = await tx.qrCheckout.create({
        data: {
          code: binderCode(),
          sellerId: user.id,
          subtotalCents: subtotal,
          feeRateBps: settings.qrFeeBps,
          feeCents: listings.reduce((s, l) => s + feeFor(l.priceCents, settings.qrFeeBps), 0),
          expiresAt: new Date(now.getTime() + settings.qrCheckoutTtlMinutes * 60_000),
          items: { create: listings.map((l) => ({ listingId: l.id, priceCents: l.priceCents })) },
        },
      });
      await tx.listing.updateMany({ where: { id: { in: listings.map((l) => l.id) } }, data: { lockedByCheckoutId: checkout.id } });
      return checkout.code;
    });
  } catch (error) {
    return failure(error);
  }
  revalidatePath("/", "layout");
  redirect(`/carpeta/${code}`);
}

export async function cancelQrCheckout(code: string) {
  const user = await getCurrentUser();
  await db.$transaction(async (tx) => {
    const checkout = await tx.qrCheckout.findFirst({ where: { code, sellerId: user.id, status: "OPEN" } });
    if (!checkout) return;
    await tx.qrCheckout.update({ where: { id: checkout.id }, data: { status: "CANCELLED" } });
    await tx.listing.updateMany({ where: { lockedByCheckoutId: checkout.id }, data: { lockedByCheckoutId: null } });
  });
  revalidatePath("/", "layout");
  redirect("/carpeta");
}

export async function payQrCheckout(code: string, checklist: string[]): Promise<ActionResult> {
  const user = await getCurrentUser();
  if (checklist.length < 4) return { ok: false, message: "Completa el checklist de verificación física antes de pagar." };
  const settings = await getSettings();
  const now = new Date();
  try {
    const result = await db.$transaction(async (tx) => {
      const checkout = await tx.qrCheckout.findUnique({
        where: { code },
        include: { seller: true, items: { include: { listing: { include: { catalog: true } } } } },
      });
      if (!checkout || checkout.status !== "OPEN") throw new LedgerError("Este QR ya no está activo.");
      if (checkout.expiresAt <= now) throw new LedgerError("Este QR expiró. Pide al vendedor que genere uno nuevo.");
      if (checkout.sellerId === user.id) throw new LedgerError("No puedes pagar tu propio QR.");
      const unavailable = checkout.items.find((i) => i.listing.status !== "ACTIVE" || i.listing.quantity < 1 || i.listing.lockedByCheckoutId !== checkout.id);
      if (unavailable) throw new LedgerError(`${unavailable.listing.catalog.name} ya no está disponible.`);

      const claimed = await tx.qrCheckout.updateMany({ where: { id: checkout.id, status: "OPEN" }, data: { status: "PAID", buyerId: user.id, paidAt: now } });
      if (claimed.count !== 1) throw new LedgerError("Este QR ya fue pagado.");

      let feeTotal = 0;
      let taxTotal = 0;
      for (const item of checkout.items) {
        const remaining = item.listing.quantity - 1;
        await tx.listing.update({
          where: { id: item.listingId },
          data: { quantity: remaining, status: remaining === 0 ? "SOLD" : "ACTIVE", lockedByCheckoutId: null },
        });
        const fee = feeFor(item.priceCents, checkout.feeRateBps);
        const tax = withholdingFor(item.priceCents, checkout.seller, settings).totalCents;
        feeTotal += fee;
        taxTotal += tax;
        await tx.order.create({
          data: {
            code: orderCode(),
            channel: "IN_PERSON",
            listingId: item.listingId,
            buyerId: user.id,
            sellerId: checkout.sellerId,
            qrCheckoutId: checkout.id,
            amountCents: item.priceCents,
            feeRateBps: checkout.feeRateBps,
            feeCents: fee,
            taxWithheldCents: tax,
            status: "COMPLETED",
            releaseReason: "QR_CHECKOUT",
            completedAt: now,
            pickedUpAt: now,
          },
        });
      }
      await tx.qrCheckout.update({ where: { id: checkout.id }, data: { feeCents: feeTotal } });
      await postLedgerEntryForUser(tx, user.id, {
        amountCents: -checkout.subtotalCents,
        type: "QR_PURCHASE",
        description: `Compra en mesa ${checkout.code} (${checkout.items.length} cartas)`,
        qrCheckoutId: checkout.id,
      });
      const payout = checkout.subtotalCents - feeTotal - taxTotal;
      await postLedgerEntryForUser(tx, checkout.sellerId, {
        amountCents: payout,
        type: "QR_SALE",
        description: `Venta en mesa ${checkout.code} (−${checkout.feeRateBps / 100}% comisión${taxTotal ? `, −${formatMXN(taxTotal)} retención` : ""})`,
        qrCheckoutId: checkout.id,
        taxWithheldCents: taxTotal,
      });
      return { sellerId: checkout.sellerId, payout, count: checkout.items.length };
    });
    await notifications.notify([
      {
        userId: result.sellerId,
        event: "QR_CHECKOUT_PAID",
        title: "Pago en mesa recibido",
        body: `${user.name ?? "Un comprador"} pagó ${result.count} cartas del QR ${code}. Recibiste ${formatMXN(result.payout)}.`,
        href: `/carpeta/${code}`,
      },
    ]);
    refresh();
    return { ok: true, message: "Pago confirmado. ¡Intercambio completado!" };
  } catch (error) {
    return failure(error);
  }
}
