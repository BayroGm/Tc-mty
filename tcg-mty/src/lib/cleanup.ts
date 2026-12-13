import "server-only";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { postLedgerEntryForUser } from "@/lib/ledger";
import { formatMXN } from "@/lib/config";
import { withholdingFor } from "@/lib/tax";
import { releaseCheckout } from "@/lib/checkout";
import { expireOffers } from "@/lib/offers";
import { processDueAuctions } from "@/lib/auctions";
import { endDueLootEvents, expireLootPickups, releaseExpiredLootClaims } from "@/lib/loot";
import { processBounties } from "@/lib/bounties";
import { processTrades } from "@/lib/trades";
import { grantXp } from "@/lib/xp";
import { notifications, type NotificationInput } from "@/lib/notifications";

export type CleanupSummary = {
  ranAt: string;
  expiredOrders: string[];
  autoReleasedOrders: string[];
  expiredCheckouts: string[];
  expiredPurchases: string[];
  expiredOffers: string[];
  closedAuctions: string[];
  unpaidAuctions: string[];
  expiredLootClaims: string[];
  endedLootEvents: string[];
  expiredLootPickups: string[];
  expiredBounties: string[];
  lapsedBountyClaims: string[];
  releasedBounties: string[];
  expiredTrades: string[];
  failedTrades: string[];
  completedTrades: string[];
  unlockedListings: number;
  errors: string[];
};

const HOUR = 3600_000;

/**
 * Idempotent maintenance job:
 *  1. Cancels ONLINE orders whose seller never deposited before deposit_due_at and refunds the buyer.
 *  2. Releases escrow to the seller when a deposited card was not picked up within the pickup window.
 *  3. Expires open QR checkouts and unlocks their listings.
 */
export async function runCleanup(trigger: "cron" | "admin", now = new Date()): Promise<CleanupSummary> {
  const settings = await getSettings();
  const run = await db.cronRun.create({ data: { job: "cleanup", trigger } });
  const summary: CleanupSummary = { ranAt: now.toISOString(), expiredOrders: [], autoReleasedOrders: [], expiredCheckouts: [], expiredPurchases: [], expiredOffers: [], closedAuctions: [], unpaidAuctions: [], expiredLootClaims: [], endedLootEvents: [], expiredLootPickups: [], expiredBounties: [], lapsedBountyClaims: [], releasedBounties: [], expiredTrades: [], failedTrades: [], completedTrades: [], unlockedListings: 0, errors: [] };
  const outbox: NotificationInput[] = [];

  try {
    const depositCutoff = new Date(now.getTime() - settings.depositDeadlineHours * HOUR);
    const staleOrders = await db.order.findMany({
      where: {
        channel: "ONLINE",
        status: "ESCROW_HELD",
        OR: [{ depositDueAt: { lte: now } }, { depositDueAt: null, createdAt: { lte: depositCutoff } }],
      },
      include: { listing: { include: { catalog: true } } },
    });

    for (const order of staleOrders) {
      try {
        const done = await db.$transaction(async (tx) => {
          const claimed = await tx.order.updateMany({
            where: { id: order.id, status: "ESCROW_HELD" },
            data: { status: "CANCELLED", cancelReason: `Sin depósito en ${settings.depositDeadlineHours} h (expirado automáticamente)` },
          });
          if (claimed.count !== 1) return false;
          await postLedgerEntryForUser(tx, order.buyerId, {
            amountCents: order.amountCents,
            type: "ESCROW_REFUND",
            description: `Reembolso automático: ${order.listing.catalog.name} no fue depositada a tiempo`,
            orderId: order.id,
          });
          await tx.listing.update({ where: { id: order.listingId }, data: { quantity: { increment: 1 }, status: "ACTIVE" } });
          return true;
        });
        if (!done) continue;
        summary.expiredOrders.push(order.code);
        outbox.push(
          {
            userId: order.buyerId,
            event: "ORDER_EXPIRED",
            title: "Pedido expirado y reembolsado",
            body: `${order.listing.catalog.name} no se depositó en tienda a tiempo. Te regresamos ${formatMXN(order.amountCents)} a tu Wallet.`,
            href: `/pedidos/${order.id}`,
            data: { orderCode: order.code },
          },
          {
            userId: order.sellerId,
            event: "ORDER_EXPIRED",
            title: "Venta cancelada por falta de depósito",
            body: `No depositaste ${order.listing.catalog.name} en ${settings.depositDeadlineHours} h. La publicación volvió a estar activa.`,
            href: `/pedidos/${order.id}`,
            data: { orderCode: order.code },
          },
        );
      } catch (error) {
        summary.errors.push(`${order.code}: ${error instanceof Error ? error.message : "error"}`);
      }
    }

    const pickupCutoff = new Date(now.getTime() - settings.pickupWindowHours * HOUR);
    const unclaimed = await db.order.findMany({
      where: { channel: "ONLINE", status: "READY_FOR_PICKUP", depositedAt: { lte: pickupCutoff }, pickupDeadlineAt: null },
      include: { listing: { include: { catalog: true } }, store: true, seller: true },
    });

    for (const order of unclaimed) {
      const tax = withholdingFor(order.amountCents, order.seller, settings);
      const payout = order.amountCents - order.feeCents - tax.totalCents;
      try {
        const done = await db.$transaction(async (tx) => {
          const claimed = await tx.order.updateMany({
            where: { id: order.id, status: "READY_FOR_PICKUP" },
            data: { status: "COMPLETED", releaseReason: "AUTO_EXPIRY", completedAt: now, taxWithheldCents: tax.totalCents },
          });
          if (claimed.count !== 1) return false;
          await postLedgerEntryForUser(tx, order.sellerId, {
            amountCents: payout,
            taxWithheldCents: tax.totalCents,
            type: "SALE_PAYOUT",
            description: `Escrow liberado automáticamente: ${order.listing.catalog.name} (−${order.feeRateBps / 100}% comisión)`,
            orderId: order.id,
          });
          return true;
        });
        if (!done) continue;
        summary.autoReleasedOrders.push(order.code);
        await grantXp([{ userId: order.sellerId, event: "SALE_COMPLETED", orderId: order.id }]);
        outbox.push(
          {
            userId: order.sellerId,
            event: "ESCROW_AUTO_RELEASED",
            title: "Pago liberado",
            body: `El comprador no recogió ${order.listing.catalog.name} en ${Math.round(settings.pickupWindowHours / 24)} días. Liberamos ${formatMXN(payout)} a tu Wallet.`,
            href: `/pedidos/${order.id}`,
            data: { orderCode: order.code },
          },
          {
            userId: order.buyerId,
            event: "ESCROW_AUTO_RELEASED",
            title: "Tu carta sigue en tienda",
            body: `Venció el plazo de recolección de ${order.listing.catalog.name}. Puedes recogerla en ${order.store?.name ?? "la tienda"} con tu QR + PIN.`,
            href: `/pedidos/${order.id}`,
            data: { orderCode: order.code },
          },
        );
      } catch (error) {
        summary.errors.push(`${order.code}: ${error instanceof Error ? error.message : "error"}`);
      }
    }

    const expiredCheckouts = await db.qrCheckout.findMany({ where: { status: "OPEN", expiresAt: { lte: now } } });
    for (const checkout of expiredCheckouts) {
      try {
        const unlocked = await db.$transaction(async (tx) => {
          const claimed = await tx.qrCheckout.updateMany({ where: { id: checkout.id, status: "OPEN" }, data: { status: "EXPIRED" } });
          if (claimed.count !== 1) return -1;
          const released = await tx.listing.updateMany({ where: { lockedByCheckoutId: checkout.id }, data: { lockedByCheckoutId: null } });
          return released.count;
        });
        if (unlocked < 0) continue;
        summary.expiredCheckouts.push(checkout.code);
        summary.unlockedListings += unlocked;
        outbox.push({
          userId: checkout.sellerId,
          event: "QR_CHECKOUT_EXPIRED",
          title: "QR de mesa expirado",
          body: `El QR ${checkout.code} expiró sin pago. Tus ${unlocked} cartas volvieron a estar disponibles.`,
          href: `/carpeta/${checkout.code}`,
          data: { checkoutCode: checkout.code },
        });
      } catch (error) {
        summary.errors.push(`${checkout.code}: ${error instanceof Error ? error.message : "error"}`);
      }
    }

    try {
      const offers = await expireOffers(now);
      summary.expiredOffers = offers.expired;
      outbox.push(...offers.outbox);
    } catch (error) {
      summary.errors.push(`ofertas: ${error instanceof Error ? error.message : "error"}`);
    }

    try {
      const auctions = await processDueAuctions(now);
      summary.closedAuctions = auctions.closed;
      summary.errors.push(...auctions.errors);
    } catch (error) {
      summary.errors.push(`subastas: ${error instanceof Error ? error.message : "error"}`);
    }

    try {
      summary.expiredLootClaims = (await releaseExpiredLootClaims(now)).released;
      summary.endedLootEvents = (await endDueLootEvents(now)).ended;
      summary.expiredLootPickups = (await expireLootPickups(now)).expired;
    } catch (error) {
      summary.errors.push(`hora de loot: ${error instanceof Error ? error.message : "error"}`);
    }

    try {
      const bounties = await processBounties(now);
      summary.expiredBounties = bounties.expired;
      summary.lapsedBountyClaims = bounties.lapsed;
      summary.releasedBounties = bounties.autoReleased;
      summary.errors.push(...bounties.errors);
    } catch (error) {
      summary.errors.push(`bounties: ${error instanceof Error ? error.message : "error"}`);
    }

    try {
      const trades = await processTrades(now);
      summary.expiredTrades = trades.expired;
      summary.failedTrades = trades.failed;
      summary.completedTrades = trades.autoCompleted;
      summary.errors.push(...trades.errors);
    } catch (error) {
      summary.errors.push(`intercambios: ${error instanceof Error ? error.message : "error"}`);
    }

    const stalePurchases = await db.checkout.findMany({ where: { status: "PENDING_PAYMENT", expiresAt: { lte: now } }, include: { auction: true } });
    for (const checkout of stalePurchases) {
      try {
        const released = await db.$transaction((tx) => releaseCheckout(tx, checkout.id, "EXPIRED"));
        if (!released) continue;
        if (checkout.source === "LOOT") {
          summary.expiredLootClaims.push(checkout.id);
          continue;
        }
        if (checkout.auction) {
          summary.unpaidAuctions.push(checkout.auction.id);
          outbox.push(
            {
              userId: checkout.buyerId,
              event: "AUCTION_PAYMENT_EXPIRED",
              title: "Perdiste la subasta por falta de pago",
              body: `No pagaste ${checkout.auction.title} (${formatMXN(checkout.totalCents)}) en 24 h. La subasta se canceló.`,
              href: `/subastas/${checkout.auction.id}`,
            },
            {
              userId: checkout.auction.sellerId,
              event: "AUCTION_PAYMENT_EXPIRED",
              title: "El ganador no pagó",
              body: `${checkout.auction.title} se canceló porque el ganador no pagó en 24 h. Las cartas regresaron a tu inventario.`,
              href: `/subastas/${checkout.auction.id}`,
            },
          );
          continue;
        }
        summary.expiredPurchases.push(checkout.id);
        outbox.push({
          userId: checkout.buyerId,
          event: "ORDER_EXPIRED",
          title: "Tu compra expiró sin pago",
          body: `No recibimos el pago de ${formatMXN(checkout.externalCents)}. Liberamos las cartas${checkout.walletAppliedCents ? ` y te devolvimos ${formatMXN(checkout.walletAppliedCents)} de saldo` : ""}.`,
          href: "/carrito",
        });
      } catch (error) {
        summary.errors.push(`checkout ${checkout.id}: ${error instanceof Error ? error.message : "error"}`);
      }
    }

    await notifications.notifyNow(outbox);
    await db.cronRun.update({ where: { id: run.id }, data: { finishedAt: new Date(), summary } });
    return summary;
  } catch (error) {
    const message = error instanceof Error ? error.message : "error";
    await db.cronRun.update({ where: { id: run.id }, data: { finishedAt: new Date(), error: message, summary } });
    throw error;
  }
}
