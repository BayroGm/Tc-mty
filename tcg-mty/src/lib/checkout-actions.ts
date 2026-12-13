"use server";

import { refresh } from "next/cache";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { LedgerError } from "@/lib/ledger";
import { ensureCheckoutPayment, settleCheckoutWithWallet } from "@/lib/checkout";
import { cancelAuction } from "@/lib/auctions";
import { notifications } from "@/lib/notifications";
import { formatMXN } from "@/lib/config";

export type PayResult = { ok: boolean; message: string; redirectUrl?: string };

function failure(error: unknown): PayResult {
  if (error instanceof LedgerError) return { ok: false, message: error.message };
  if (error instanceof Error && error.message.includes("LEDGER_")) return { ok: false, message: "El ledger rechazó el movimiento por inconsistencia de saldo." };
  throw error;
}

const TITLES = { AUCTION: "Subasta ganada", LOOT: "Hora de Loot", OFFER: "Oferta aceptada", CART: "Compra" } as const;

/** Pays a pending auction win / loot claim with the wallet (all of it) or with Mercado Pago. */
export async function payPendingCheckout(checkoutId: string, method: "WALLET" | "CARD"): Promise<PayResult> {
  try {
    const user = await getCurrentUser();
    const checkout = await db.checkout.findFirst({ where: { id: checkoutId, buyerId: user.id } });
    if (!checkout) return { ok: false, message: "Compra no encontrada." };
    if (checkout.status !== "PENDING_PAYMENT") return { ok: false, message: "Esta compra ya no está pendiente de pago." };

    if (method === "CARD") {
      const pay = await ensureCheckoutPayment(checkout.id, user, `TCG MTY · ${TITLES[checkout.source]}`);
      return { ok: true, message: "Redirigiendo a Mercado Pago…", redirectUrl: pay.initPoint };
    }

    const settings = await getSettings();
    const outbox = await db.$transaction((tx) => settleCheckoutWithWallet(tx, checkout.id, user.id, settings));
    await notifications.notify(outbox);
    refresh();
    return { ok: true, message: `Pagaste ${formatMXN(checkout.totalCents)} con tu saldo. Quedó protegido en Escrow.` };
  } catch (error) {
    return failure(error);
  }
}

export async function cancelAuctionAction(auctionId: string): Promise<PayResult> {
  try {
    const user = await getCurrentUser();
    await cancelAuction(user, auctionId);
    refresh();
    return { ok: true, message: "Subasta cancelada. Las cartas regresaron a tu inventario." };
  } catch (error) {
    return failure(error);
  }
}
