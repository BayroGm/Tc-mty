"use server";

import { refresh } from "next/cache";
import { db } from "@/lib/db";
import { ADMIN_ROLES, getCurrentUser, hasRole, type AppRole } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { LedgerError, postLedgerEntryForUser } from "@/lib/ledger";
import { recomputeIndexedListings } from "@/lib/listings";
import { notifications } from "@/lib/notifications";
import { runCleanup, type CleanupSummary } from "@/lib/cleanup";
import { formatMXN } from "@/lib/config";
import { resolveDispute as resolveDisputeCore } from "@/lib/disputes";

export type AdminResult = { ok: boolean; message: string };

async function requireAdmin() {
  const user = await getCurrentUser();
  if (!hasRole(user, ADMIN_ROLES)) throw new LedgerError("Solo el Super Admin puede hacer esto.");
  return user;
}

async function guarded<T extends AdminResult>(fn: (admin: Awaited<ReturnType<typeof requireAdmin>>) => Promise<T>): Promise<T | AdminResult> {
  try {
    return await fn(await requireAdmin());
  } catch (error) {
    if (error instanceof LedgerError) return { ok: false, message: error.message };
    throw error;
  }
}

export async function processPayout(payoutId: string, decision: "PAID" | "REJECTED", details: { speiReference?: string; reason?: string }) {
  return guarded(async (admin) => {
    const reference = (details.speiReference ?? "").trim().toUpperCase();
    if (decision === "PAID" && !/^[A-Z0-9]{6,30}$/.test(reference)) throw new LedgerError("Captura la clave de rastreo SPEI (6 a 30 caracteres alfanuméricos).");
    const payout = await db.$transaction(async (tx) => {
      const claimed = await tx.payoutRequest.updateMany({
        where: { id: payoutId, status: "REQUESTED" },
        data:
          decision === "PAID"
            ? { status: "PAID", processedAt: new Date(), speiReference: reference, processedById: admin.id }
            : { status: "REJECTED", processedAt: new Date(), rejectionReason: (details.reason ?? "").trim() || "Datos bancarios no verificados", processedById: admin.id },
      });
      if (claimed.count !== 1) throw new LedgerError("Esta solicitud ya fue procesada.");
      const p = await tx.payoutRequest.findUniqueOrThrow({ where: { id: payoutId } });
      if (decision === "REJECTED") {
        await postLedgerEntryForUser(tx, p.userId, {
          amountCents: p.amountCents,
          type: "PAYOUT_REVERSAL",
          description: `Retiro rechazado: ${p.rejectionReason}`,
          payoutRequestId: p.id,
        });
      }
      return p;
    });
    await notifications.notify([
      decision === "PAID"
        ? {
            userId: payout.userId,
            event: "PAYOUT_PAID",
            title: "Retiro enviado por SPEI",
            body: `${formatMXN(payout.amountCents)} enviados a ${payout.bankName} ···${payout.clabe.slice(-4)}. Clave de rastreo: ${payout.speiReference}.`,
            href: "/perfil",
          }
        : {
            userId: payout.userId,
            event: "PAYOUT_REJECTED",
            title: "Retiro rechazado",
            body: `${payout.rejectionReason}. Regresamos ${formatMXN(payout.amountCents)} a tu Wallet.`,
            href: "/perfil",
          },
    ]);
    refresh();
    return { ok: true, message: decision === "PAID" ? "Retiro marcado como pagado." : "Retiro rechazado y saldo devuelto." };
  });
}

export async function updateSettings(input: {
  usdToMxnRate: number;
  escrowFeeBps: number;
  qrFeeBps: number;
  isrWithholdingBps: number;
  isrWithholdingNoRfcBps: number;
  ivaWithholdingBps: number;
  depositDeadlineHours: number;
  pickupWindowHours: number;
  qrCheckoutTtlMinutes: number;
  checkoutTtlMinutes: number;
  minPayoutPesos: number;
  minTopUpPesos: number;
  tradeFeePesos: number;
}) {
  return guarded(async (admin) => {
    const rate = Number(input.usdToMxnRate);
    if (!(rate >= 5 && rate <= 50)) throw new LedgerError("El tipo de cambio debe estar entre 5 y 50 MXN por USD.");
    const intIn = (v: number, min: number, max: number) => Number.isInteger(v) && v >= min && v <= max;
    if (!intIn(input.escrowFeeBps, 0, 3000) || !intIn(input.qrFeeBps, 0, 3000)) throw new LedgerError("Las comisiones deben estar entre 0% y 30%.");
    if (!intIn(input.isrWithholdingBps, 0, 3500) || !intIn(input.isrWithholdingNoRfcBps, 0, 3500) || !intIn(input.ivaWithholdingBps, 0, 1600)) {
      throw new LedgerError("Revisa las tasas de retención.");
    }
    if (!intIn(input.depositDeadlineHours, 1, 720) || !intIn(input.pickupWindowHours, 1, 2160)) throw new LedgerError("Revisa los plazos en horas.");
    if (!intIn(input.qrCheckoutTtlMinutes, 1, 1440) || !intIn(input.checkoutTtlMinutes, 15, 10080)) throw new LedgerError("Revisa las vigencias en minutos.");
    if (!(input.minPayoutPesos >= 1) || !(input.minTopUpPesos >= 10)) throw new LedgerError("Revisa los montos mínimos.");
    if (!(input.tradeFeePesos >= 0 && input.tradeFeePesos <= 1000)) throw new LedgerError("La comisión por intercambio debe estar entre $0 y $1,000 MXN.");

    const before = await getSettings();
    await db.systemSettings.update({
      where: { id: 1 },
      data: {
        usdToMxnRate: Math.round(rate * 10000) / 10000,
        escrowFeeBps: input.escrowFeeBps,
        qrFeeBps: input.qrFeeBps,
        isrWithholdingBps: input.isrWithholdingBps,
        isrWithholdingNoRfcBps: input.isrWithholdingNoRfcBps,
        ivaWithholdingBps: input.ivaWithholdingBps,
        depositDeadlineHours: input.depositDeadlineHours,
        pickupWindowHours: input.pickupWindowHours,
        qrCheckoutTtlMinutes: input.qrCheckoutTtlMinutes,
        checkoutTtlMinutes: input.checkoutTtlMinutes,
        minPayoutCents: Math.round(input.minPayoutPesos * 100),
        minTopUpCents: Math.round(input.minTopUpPesos * 100),
        tradeFeeCents: Math.round(input.tradeFeePesos * 100),
        updatedById: admin.id,
      },
    });
    const repriced = before.usdToMxnRate !== rate ? await recomputeIndexedListings(rate) : 0;
    refresh();
    return { ok: true, message: repriced ? `Configuración guardada. ${repriced} publicaciones indexadas a USD se re-preciaron.` : "Configuración guardada." };
  });
}

export async function runCleanupNow(): Promise<{ ok: boolean; message: string; summary?: CleanupSummary }> {
  const result = await guarded(async () => {
    const summary = await runCleanup("admin");
    refresh();
    return { ok: true, message: "Limpieza ejecutada.", summary };
  });
  return result;
}

export async function updateUserAccess(userId: string, input: { role: AppRole; storeId: string | null }) {
  return guarded(async (admin) => {
    if (!["BUYER", "SELLER", "STORE_STAFF", "SUPER_ADMIN"].includes(input.role)) throw new LedgerError("Rol inválido.");
    if (userId === admin.id && input.role !== "SUPER_ADMIN") throw new LedgerError("No puedes quitarte el rol de Super Admin a ti mismo.");
    let storeId: string | null = null;
    if (input.role === "STORE_STAFF") {
      if (!input.storeId) throw new LedgerError("Selecciona la tienda del staff.");
      const store = await db.store.findUnique({ where: { id: input.storeId } });
      if (!store) throw new LedgerError("Tienda no encontrada.");
      storeId = store.id;
    }
    await db.user.update({
      where: { id: userId },
      data: { role: input.role, storeId, ...(input.role === "SELLER" ? { sellerSince: new Date() } : {}) },
    });
    refresh();
    return { ok: true, message: "Permisos actualizados." };
  });
}

export async function setUserSuspended(userId: string, suspended: boolean) {
  return guarded(async (admin) => {
    if (userId === admin.id) throw new LedgerError("No puedes suspender tu propia cuenta.");
    await db.$transaction([
      db.user.update({ where: { id: userId }, data: { suspendedAt: suspended ? new Date() : null } }),
      ...(suspended ? [db.session.deleteMany({ where: { userId } }), db.listing.updateMany({ where: { sellerId: userId, status: "ACTIVE" }, data: { status: "PAUSED" } })] : []),
    ]);
    refresh();
    return { ok: true, message: suspended ? "Usuario suspendido, sesiones cerradas y publicaciones pausadas." : "Usuario reactivado." };
  });
}

export async function resolveDisputeAction(disputeId: string, input: { type: "RELEASE_SELLER" | "REFUND_BUYER" | "PARTIAL_REFUND" | "NO_ACTION"; refundPesos?: number; note: string }) {
  return guarded(async (admin) => {
    const resolution =
      input.type === "PARTIAL_REFUND" ? { type: "PARTIAL_REFUND" as const, refundCents: Math.round((input.refundPesos ?? 0) * 100) } : { type: input.type };
    const result = await resolveDisputeCore(admin, disputeId, resolution, input.note);
    refresh();
    return {
      ok: true,
      message:
        input.type === "NO_ACTION"
          ? "Disputa cerrada sin movimientos."
          : `Disputa resuelta: ${formatMXN(result.refund)} reembolsados al comprador, ${formatMXN(result.released)} liberados al vendedor.`,
    };
  });
}

export async function markDisputeUnderReview(disputeId: string) {
  return guarded(async () => {
    const updated = await db.dispute.updateMany({ where: { id: disputeId, status: "OPEN" }, data: { status: "UNDER_REVIEW" } });
    if (updated.count !== 1) throw new LedgerError("La disputa ya no está abierta.");
    refresh();
    return { ok: true, message: "Disputa marcada en revisión." };
  });
}
