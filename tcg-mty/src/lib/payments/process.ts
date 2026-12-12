import "server-only";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { postLedgerEntryForUser } from "@/lib/ledger";
import { finalizeCheckout } from "@/lib/checkout";
import { formatMXN } from "@/lib/config";
import { notifications, type NotificationInput } from "@/lib/notifications";
import { fetchPayment, refundPayment } from "@/lib/payments/mercadopago";

export type ProcessOutcome =
  | "approved"
  | "already_processed"
  | "pending"
  | "rejected"
  | "refunded_late"
  | "reversed"
  | "flagged"
  | "unknown_reference";

const STATUS_MAP: Record<string, "REFUNDED" | "CHARGED_BACK"> = { refunded: "REFUNDED", charged_back: "CHARGED_BACK" };

/**
 * Reconciles one Mercado Pago payment against our records. Safe to call any number of times for the
 * same payment (webhook retries, return-page sync): money only moves on the first PENDING → APPROVED claim.
 */
export async function processMercadoPagoPayment(externalPaymentId: string): Promise<ProcessOutcome> {
  const mp = await fetchPayment(externalPaymentId);
  const reference = mp.external_reference ?? "";
  const payment = reference ? await db.payment.findUnique({ where: { id: reference }, include: { checkout: true } }) : null;
  if (!payment) return "unknown_reference";

  const mpId = String(mp.id ?? externalPaymentId);
  const mpStatus = mp.status ?? "unknown";
  const method = [mp.payment_type_id, mp.payment_method_id].filter(Boolean).join(":") || null;
  const amountCents = Math.round((mp.transaction_amount ?? 0) * 100);

  if (mpStatus === "approved") {
    if (mp.currency_id !== "MXN" || amountCents !== payment.amountCents) {
      await db.$transaction(async (tx) => {
        const flagged = await tx.payment.updateMany({
          where: { id: payment.id, status: "PENDING" },
          data: { status: "FLAGGED", externalPaymentId: mpId, externalStatus: mpStatus, paymentMethod: method },
        });
        if (flagged.count === 1) {
          await tx.dispute.create({
            data: {
              paymentId: payment.id,
              reason: `Monto o moneda no coinciden: esperado ${formatMXN(payment.amountCents)} MXN, recibido ${amountCents / 100} ${mp.currency_id}.`,
            },
          });
        }
      });
      return "flagged";
    }

    const settings = await getSettings();
    const outbox: NotificationInput[] = [];
    const result = await db.$transaction(async (tx) => {
      const claimed = await tx.payment.updateMany({
        where: { id: payment.id, status: "PENDING" },
        data: { status: "APPROVED", externalPaymentId: mpId, externalStatus: mpStatus, paymentMethod: method, approvedAt: new Date() },
      });
      if (claimed.count !== 1) {
        const current = await tx.payment.findUniqueOrThrow({ where: { id: payment.id } });
        if (current.externalPaymentId === mpId) return "already_processed" as const;
        return "duplicate" as const;
      }

      if (payment.purpose === "TOP_UP") {
        await postLedgerEntryForUser(tx, payment.userId, {
          amountCents: payment.amountCents,
          type: "TOP_UP",
          description: `Recarga con Mercado Pago (${method ?? "pago"})`,
          paymentId: payment.id,
        });
        outbox.push({
          userId: payment.userId,
          event: "PAYMENT_APPROVED",
          title: "Recarga acreditada",
          body: `Abonamos ${formatMXN(payment.amountCents)} a tu Wallet.`,
          href: "/wallet",
        });
        return "approved" as const;
      }

      const checkout = payment.checkoutId ? await tx.checkout.findUnique({ where: { id: payment.checkoutId } }) : null;
      if (!checkout || checkout.status !== "PENDING_PAYMENT") return "late" as const;
      await postLedgerEntryForUser(tx, payment.userId, {
        amountCents: payment.amountCents,
        type: "PAYMENT_IN",
        description: `Pago con Mercado Pago (${method ?? "pago"})`,
        paymentId: payment.id,
        checkoutId: checkout.id,
      });
      await postLedgerEntryForUser(tx, payment.userId, {
        amountCents: -payment.amountCents,
        type: "ESCROW_HOLD",
        description: "Compra retenida en Escrow",
        paymentId: payment.id,
        checkoutId: checkout.id,
      });
      outbox.push(...(await finalizeCheckout(tx, checkout.id, settings)));
      return "approved" as const;
    });

    if (result === "duplicate") {
      await refundPayment(mpId, "duplicate");
      await db.dispute.create({ data: { paymentId: payment.id, reason: `Pago duplicado ${mpId} para la misma referencia; reembolsado automáticamente.` } });
      return "refunded_late";
    }
    if (result === "late") {
      await refundPayment(mpId, "late");
      await db.payment.update({ where: { id: payment.id }, data: { status: "REFUNDED", externalStatus: "refunded_by_platform" } });
      await notifications.notify([
        {
          userId: payment.userId,
          event: "PAYMENT_REFUNDED",
          title: "Pago reembolsado",
          body: `Tu pago de ${formatMXN(payment.amountCents)} llegó después de que expiró o se canceló el checkout. Lo reembolsamos a tu método de pago.`,
          href: `/pagos/${payment.id}`,
        },
      ]);
      return "refunded_late";
    }
    await notifications.notify(outbox);
    return result;
  }

  const reversal = STATUS_MAP[mpStatus];
  if (reversal) {
    const changed = await db.$transaction(async (tx) => {
      const updated = await tx.payment.updateMany({
        where: { id: payment.id, status: "APPROVED", externalPaymentId: mpId },
        data: { status: reversal, externalStatus: mpStatus },
      });
      if (updated.count === 1) {
        await tx.dispute.create({
          data: { paymentId: payment.id, reason: `Mercado Pago reportó ${mpStatus} (${mp.status_detail ?? "sin detalle"}). Revisar Escrow y saldo del usuario.` },
        });
      }
      return updated.count === 1;
    });
    return changed ? "reversed" : "already_processed";
  }

  await db.payment.updateMany({
    where: { id: payment.id, status: "PENDING" },
    data: { externalStatus: mpStatus, paymentMethod: method },
  });
  return mpStatus === "rejected" || mpStatus === "cancelled" ? "rejected" : "pending";
}
