"use server";

import { refresh } from "next/cache";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { LedgerError, postLedgerEntryForUser } from "@/lib/ledger";
import { ensureStoreAccount, resolveManagedStore } from "@/lib/stores";
import { validateClabe } from "@/lib/clabe";
import { TAX_REGIMES, validateRfc } from "@/lib/tax";
import { formatMXN } from "@/lib/config";
import { evaluatePriceWatchesFor } from "@/lib/price-watch";

export type StoreResult = { ok: boolean; message: string };

async function withStore<T extends StoreResult>(slug: string | null, fn: (ctx: { storeId: string; storeName: string; accountId: string }) => Promise<T>): Promise<T | StoreResult> {
  try {
    const user = await getCurrentUser();
    const store = await resolveManagedStore(user, slug);
    const account = await ensureStoreAccount(store.id);
    return await fn({ storeId: store.id, storeName: store.name, accountId: account.id });
  } catch (error) {
    if (error instanceof LedgerError) return { ok: false, message: error.message };
    throw error;
  }
}

export async function updateStoreListing(slug: string | null, listingId: string, input: { pricePesos: number; quantity: number; active: boolean }) {
  return withStore(slug, async ({ storeId, accountId }) => {
    const listing = await db.listing.findFirst({ where: { id: listingId, sellerId: accountId, officialStoreId: storeId } });
    if (!listing) throw new LedgerError("Publicación no encontrada en el inventario de la tienda.");
    if (listing.lockedByCheckoutId) throw new LedgerError("Esta publicación está apartada; intenta en unos minutos.");
    if (listing.status === "LOCKED") throw new LedgerError("Esta publicación está en custodia; no puede editarse.");
    const quantity = Math.floor(input.quantity);
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > 999) throw new LedgerError("Cantidad inválida.");
    const priceCents = Math.round(input.pricePesos * 100);
    if (listing.pricingMode === "FIXED_MXN" && !(priceCents >= 500 && priceCents <= 100_000_000)) throw new LedgerError("Precio entre $5 y $1,000,000.");
    await db.listing.update({
      where: { id: listing.id },
      data: {
        quantity,
        ...(listing.pricingMode === "FIXED_MXN" ? { priceCents } : {}),
        status: quantity === 0 ? "SOLD" : input.active ? "ACTIVE" : "PAUSED",
      },
    });
    const nextPrice = listing.pricingMode === "FIXED_MXN" ? priceCents : listing.priceCents;
    if (quantity > 0 && input.active && (nextPrice < listing.priceCents || listing.status !== "ACTIVE")) await evaluatePriceWatchesFor([listing.id]);
    refresh();
    return { ok: true, message: "Inventario actualizado." };
  });
}

export async function updateStoreFiscal(slug: string | null, input: { rfc: string; taxRegime: string; legalName: string }) {
  return withStore(slug, async ({ accountId }) => {
    const check = validateRfc(input.rfc);
    if (!check.ok) throw new LedgerError(check.message);
    if (!TAX_REGIMES[input.taxRegime]) throw new LedgerError("Selecciona el régimen fiscal de la tienda.");
    const legalName = input.legalName.trim().slice(0, 120);
    if (legalName.length < 3) throw new LedgerError("Escribe la razón social.");
    await db.user.update({ where: { id: accountId }, data: { rfc: check.rfc, taxRegime: input.taxRegime, legalName } });
    refresh();
    return { ok: true, message: "Datos fiscales de la tienda guardados." };
  });
}

export async function addStoreBankAccount(slug: string | null, input: { clabe: string; accountHolder: string }) {
  return withStore(slug, async ({ accountId }) => {
    const check = validateClabe(input.clabe);
    if (!check.ok) throw new LedgerError(check.message);
    const holder = input.accountHolder.trim().slice(0, 120);
    if (holder.length < 3) throw new LedgerError("Escribe el titular de la cuenta.");
    const count = await db.bankAccount.count({ where: { userId: accountId, deletedAt: null } });
    if (count >= 3) throw new LedgerError("La tienda ya tiene 3 cuentas registradas.");
    await db.bankAccount.upsert({
      where: { userId_clabe: { userId: accountId, clabe: check.clabe } },
      create: { userId: accountId, clabe: check.clabe, bankName: check.bankName, accountHolder: holder, isDefault: count === 0 },
      update: { deletedAt: null, accountHolder: holder },
    });
    refresh();
    return { ok: true, message: `Cuenta ${check.bankName} ···${check.clabe.slice(-4)} registrada.` };
  });
}

export async function requestStorePayout(slug: string | null, input: { bankAccountId: string; amountPesos: number }) {
  return withStore(slug, async ({ accountId, storeName }) => {
    const settings = await getSettings();
    const account = await db.bankAccount.findFirst({ where: { id: input.bankAccountId, userId: accountId, deletedAt: null } });
    if (!account) throw new LedgerError("Selecciona una cuenta CLABE de la tienda.");
    const amountCents = Math.round(input.amountPesos * 100);
    if (!(amountCents >= settings.minPayoutCents)) throw new LedgerError(`El retiro mínimo es ${formatMXN(settings.minPayoutCents)}.`);
    await db.$transaction(async (tx) => {
      const wallet = await tx.wallet.findUniqueOrThrow({ where: { userId: accountId } });
      const request = await tx.payoutRequest.create({
        data: { userId: accountId, walletId: wallet.id, bankAccountId: account.id, amountCents, clabe: account.clabe, bankName: account.bankName, accountHolder: account.accountHolder },
      });
      await postLedgerEntryForUser(tx, accountId, {
        amountCents: -amountCents,
        type: "PAYOUT_HOLD",
        description: `Retiro de ${storeName} a ${account.bankName} ···${account.clabe.slice(-4)}`,
        payoutRequestId: request.id,
      });
    });
    refresh();
    return { ok: true, message: `Retiro de ${formatMXN(amountCents)} solicitado para ${storeName}.` };
  });
}
