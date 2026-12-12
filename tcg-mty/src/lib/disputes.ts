import "server-only";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { LedgerError, postLedgerEntryForUser } from "@/lib/ledger";
import { restockListing } from "@/lib/checkout";
import { withholdingFor } from "@/lib/tax";
import { feeFor, formatMXN } from "@/lib/config";
import { notifications, type NotificationInput } from "@/lib/notifications";

export const MAX_EVIDENCE = 8;

export function sanitizeEvidence(urls: string[] | undefined) {
  const out: string[] = [];
  for (const raw of urls ?? []) {
    const value = raw.trim();
    if (!value) continue;
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new LedgerError(`URL de evidencia inválida: ${value.slice(0, 60)}`);
    }
    if (url.protocol !== "https:") throw new LedgerError("Las URLs de evidencia deben usar https.");
    out.push(url.toString().slice(0, 500));
  }
  if (out.length > MAX_EVIDENCE) throw new LedgerError(`Máximo ${MAX_EVIDENCE} URLs de evidencia.`);
  return [...new Set(out)];
}

/** Buyer (or admin) freezes an online order still in escrow; cron and counter will skip it until resolved. */
export async function openOrderDispute(actor: { id: string; role: string; name: string | null }, orderId: string, input: { reason: string; evidenceUrls?: string[] }) {
  const reason = input.reason.trim();
  if (reason.length < 10) throw new LedgerError("Describe el problema (mínimo 10 caracteres).");
  const evidence = sanitizeEvidence(input.evidenceUrls);
  const dispute = await db.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId }, include: { listing: { include: { catalog: true } } } });
    if (!order) throw new LedgerError("Pedido no encontrado.");
    if (order.buyerId !== actor.id && actor.role !== "SUPER_ADMIN") throw new LedgerError("Solo el comprador puede abrir una disputa.");
    if (order.channel !== "ONLINE") throw new LedgerError("Las ventas en mesa se disputan al momento del pago.");
    const frozen = await tx.order.updateMany({ where: { id: order.id, status: { in: ["ESCROW_HELD", "READY_FOR_PICKUP"] } }, data: { status: "DISPUTED" } });
    if (frozen.count !== 1) throw new LedgerError("Solo puedes disputar pedidos con el pago aún retenido en Escrow.");
    return tx.dispute.create({
      data: { orderId: order.id, openedById: actor.id, reason: reason.slice(0, 2000), evidenceUrls: evidence, amountCents: order.amountCents },
      include: { order: { include: { listing: { include: { catalog: true } } } } },
    });
  });
  await notifications.notify([
    {
      userId: dispute.order!.sellerId,
      event: "DISPUTE_OPENED",
      title: "Abrieron una disputa en tu venta",
      body: `El pago de ${dispute.order!.listing.catalog.name} (${formatMXN(dispute.amountCents)}) quedó congelado mientras revisamos el caso.`,
      href: `/pedidos/${dispute.order!.id}`,
    },
  ]);
  return dispute;
}

export async function addDisputeEvidence(actor: { id: string; role: string }, disputeId: string, urls: string[]) {
  const evidence = sanitizeEvidence(urls);
  if (evidence.length === 0) throw new LedgerError("Agrega al menos una URL.");
  const dispute = await db.dispute.findUnique({ where: { id: disputeId }, include: { order: true, qrCheckout: true } });
  if (!dispute) throw new LedgerError("Disputa no encontrada.");
  const parties = [dispute.order?.buyerId, dispute.order?.sellerId, dispute.qrCheckout?.buyerId, dispute.qrCheckout?.sellerId].filter(Boolean);
  if (!parties.includes(actor.id) && actor.role !== "SUPER_ADMIN") throw new LedgerError("No participas en esta disputa.");
  if (dispute.status !== "OPEN" && dispute.status !== "UNDER_REVIEW") throw new LedgerError("La disputa ya está cerrada.");
  const merged = [...new Set([...dispute.evidenceUrls, ...evidence])];
  if (merged.length > MAX_EVIDENCE * 2) throw new LedgerError("La disputa alcanzó el máximo de evidencias.");
  await db.dispute.update({ where: { id: disputeId }, data: { evidenceUrls: merged } });
}

export type Resolution = { type: "RELEASE_SELLER" } | { type: "REFUND_BUYER" } | { type: "PARTIAL_REFUND"; refundCents: number } | { type: "NO_ACTION" };

/**
 * Atomic settlement of a dispute. Moves the frozen escrow with append-only ledger entries:
 * refunds go back to the buyer's wallet (ESCROW_REFUND) and the remainder is paid to the seller
 * (SALE_PAYOUT) minus platform fee and tax withholding computed on the seller's portion only.
 */
export async function resolveDispute(admin: { id: string }, disputeId: string, resolution: Resolution, note: string) {
  const text = note.trim();
  if (text.length < 5) throw new LedgerError("Escribe la justificación de la resolución.");
  const settings = await getSettings();
  const outbox: NotificationInput[] = [];

  const summary = await db.$transaction(async (tx) => {
    const dispute = await tx.dispute.findUnique({ where: { id: disputeId } });
    if (!dispute) throw new LedgerError("Disputa no encontrada.");
    if (dispute.status !== "OPEN" && dispute.status !== "UNDER_REVIEW") throw new LedgerError("Esta disputa ya fue resuelta.");

    const orders = await tx.order.findMany({
      where: dispute.orderId ? { id: dispute.orderId } : dispute.qrCheckoutId ? { qrCheckoutId: dispute.qrCheckoutId } : { id: "__none__" },
      include: { seller: true, listing: { include: { catalog: true } } },
      orderBy: { createdAt: "asc" },
    });
    const frozen = orders.filter((o) => o.status === "DISPUTED");

    if (resolution.type === "NO_ACTION") {
      if (frozen.length > 0) throw new LedgerError("Hay fondos congelados: elige liberar, reembolsar o reembolso parcial.");
      await tx.dispute.update({
        where: { id: dispute.id },
        data: { status: "CLOSED", resolutionType: "NO_ACTION", resolution: text, resolvedById: admin.id, resolvedAt: new Date() },
      });
      return { refund: 0, released: 0, orders: 0 };
    }

    if (frozen.length === 0) throw new LedgerError("Esta disputa no tiene fondos congelados que resolver.");
    const total = frozen.reduce((s, o) => s + o.amountCents, 0);
    const refund = resolution.type === "REFUND_BUYER" ? total : resolution.type === "RELEASE_SELLER" ? 0 : resolution.refundCents;
    if (!Number.isInteger(refund) || refund < 0 || refund > total) throw new LedgerError("Monto de reembolso inválido.");
    if (resolution.type === "PARTIAL_REFUND" && (refund === 0 || refund === total)) throw new LedgerError("El reembolso parcial debe ser mayor a $0 y menor al total.");

    const shares = frozen.map((o) => Math.floor((refund * o.amountCents) / total));
    shares[shares.length - 1] += refund - shares.reduce((s, v) => s + v, 0);

    let released = 0;
    for (const [idx, order] of frozen.entries()) {
      const orderRefund = shares[idx];
      const sellerGross = order.amountCents - orderRefund;
      const fee = feeFor(sellerGross, order.feeRateBps);
      const tax = sellerGross > 0 ? withholdingFor(sellerGross, order.seller, settings).totalCents : 0;
      const payout = sellerGross - fee - tax;
      const full = orderRefund === order.amountCents;

      const claimed = await tx.order.updateMany({
        where: { id: order.id, status: "DISPUTED" },
        data: {
          status: full ? "CANCELLED" : "COMPLETED",
          refundedCents: orderRefund,
          feeCents: fee,
          taxWithheldCents: tax,
          completedAt: full ? null : new Date(),
          cancelReason: full ? `Disputa resuelta: reembolso total al comprador` : null,
        },
      });
      if (claimed.count !== 1) throw new LedgerError("Un pedido de la disputa cambió de estado; recarga.");

      if (orderRefund > 0) {
        await postLedgerEntryForUser(tx, order.buyerId, {
          amountCents: orderRefund,
          type: "ESCROW_REFUND",
          description: `Disputa: reembolso ${full ? "total" : "parcial"} de ${order.listing.catalog.name}`,
          orderId: order.id,
          qrCheckoutId: order.qrCheckoutId ?? undefined,
        });
      }
      if (payout > 0) {
        await postLedgerEntryForUser(tx, order.sellerId, {
          amountCents: payout,
          type: "SALE_PAYOUT",
          description: `Disputa: pago liberado de ${order.listing.catalog.name}${orderRefund ? ` (−${formatMXN(orderRefund)} reembolso)` : ""}`,
          orderId: order.id,
          qrCheckoutId: order.qrCheckoutId ?? undefined,
          taxWithheldCents: tax,
        });
        released += payout;
      }
      if (full) await restockListing(tx, order.listingId, order.quantity);
    }

    const status = resolution.type === "RELEASE_SELLER" ? "RESOLVED_SELLER" : resolution.type === "REFUND_BUYER" ? "RESOLVED_BUYER" : "CLOSED";
    await tx.dispute.update({
      where: { id: dispute.id },
      data: { status, resolutionType: resolution.type, refundCents: refund, resolution: text, resolvedById: admin.id, resolvedAt: new Date() },
    });

    const buyerId = frozen[0].buyerId;
    const sellerId = frozen[0].sellerId;
    outbox.push(
      {
        userId: buyerId,
        event: "DISPUTE_RESOLVED",
        title: "Disputa resuelta",
        body: refund > 0 ? `Te reembolsamos ${formatMXN(refund)} a tu Wallet. ${text}` : `El pago se liberó al vendedor. ${text}`,
        href: "/wallet",
      },
      {
        userId: sellerId,
        event: "DISPUTE_RESOLVED",
        title: "Disputa resuelta",
        body: released > 0 ? `Liberamos ${formatMXN(released)} a tu Wallet${refund ? ` (se reembolsaron ${formatMXN(refund)} al comprador)` : ""}. ${text}` : `Se reembolsó el total al comprador. ${text}`,
        href: "/wallet",
      },
    );
    return { refund, released, orders: frozen.length };
  });

  await notifications.notify(outbox);
  return summary;
}
