"use server";

import { refresh } from "next/cache";
import { getCurrentUser } from "@/lib/session";
import { LedgerError } from "@/lib/ledger";
import { createOffer, respondToOffer, type OfferResponse } from "@/lib/offers";
import { ensureCheckoutPayment } from "@/lib/checkout";
import { db } from "@/lib/db";

export type OfferActionResult = { ok: boolean; message: string; redirectUrl?: string };

async function run(fn: () => Promise<OfferActionResult>): Promise<OfferActionResult> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof LedgerError) return { ok: false, message: error.message };
    throw error;
  }
}

export async function submitOffer(input: { items: { listingId: string; quantity: number }[]; amountPesos: number; message: string }) {
  return run(async () => {
    const user = await getCurrentUser();
    const offer = await createOffer(user, { items: input.items, amountCents: Math.round(input.amountPesos * 100), message: input.message });
    refresh();
    return { ok: true, message: "Oferta enviada. El vendedor tiene 24 h para responder.", redirectUrl: `/ofertas?tab=enviadas#${offer.id}` };
  });
}

export async function answerOffer(offerId: string, response: { action: "ACCEPT" | "REJECT" | "WITHDRAW" } | { action: "COUNTER"; amountPesos: number; message?: string }) {
  return run(async () => {
    const user = await getCurrentUser();
    const payload: OfferResponse = response.action === "COUNTER" ? { action: "COUNTER", amountCents: Math.round(response.amountPesos * 100), message: response.message } : response;
    const result = await respondToOffer(user, offerId, payload);
    refresh();
    return { ok: true, message: result.message };
  });
}

export async function payAcceptedOffer(offerId: string) {
  return run(async () => {
    const user = await getCurrentUser();
    const offer = await db.offer.findFirst({ where: { id: offerId, buyerId: user.id, status: "ACCEPTED" }, include: { items: true } });
    if (!offer?.checkoutId) return { ok: false, message: "No hay un pago pendiente para esta oferta." };
    const pay = await ensureCheckoutPayment(offer.checkoutId, user, `TCG MTY · Oferta aceptada (${offer.items.length} publicaciones)`);
    return { ok: true, message: "Redirigiendo a Mercado Pago…", redirectUrl: pay.initPoint };
  });
}
