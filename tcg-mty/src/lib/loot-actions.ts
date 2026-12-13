"use server";

import { refresh } from "next/cache";
import { getCurrentUser } from "@/lib/session";
import { LedgerError } from "@/lib/ledger";
import { ensureStoreAccount, resolveManagedStore } from "@/lib/stores";
import { addLootItem, cancelLootEvent, createLootEvent, publishLootEvent, removeLootItem, updateLootEvent, type LootEventInput } from "@/lib/loot";

export type LootActionResult = { ok: boolean; message: string; id?: string };

async function withStore(slug: string | null, fn: (ctx: { user: Awaited<ReturnType<typeof getCurrentUser>>; storeId: string; accountId: string }) => Promise<LootActionResult>): Promise<LootActionResult> {
  try {
    const user = await getCurrentUser();
    const store = await resolveManagedStore(user, slug);
    const account = await ensureStoreAccount(store.id);
    const result = await fn({ user, storeId: store.id, accountId: account.id });
    refresh();
    return result;
  } catch (error) {
    if (error instanceof LedgerError) return { ok: false, message: error.message };
    throw error;
  }
}

export async function saveLootEvent(slug: string | null, eventId: string | null, input: LootEventInput) {
  return withStore(slug, async ({ user, storeId, accountId }) => {
    if (eventId) {
      await updateLootEvent({ storeId, accountId }, eventId, input);
      return { ok: true, message: "Drop actualizado.", id: eventId };
    }
    const event = await createLootEvent(user, { storeId, accountId }, input);
    return { ok: true, message: "Drop creado como borrador. Agrega cartas y publícalo.", id: event.id };
  });
}

export async function addItemToLoot(slug: string | null, eventId: string, input: { listingId: string; quantity: number; dropPricePesos: number }) {
  return withStore(slug, async ({ storeId, accountId }) => {
    const name = await addLootItem({ storeId, accountId }, eventId, { listingId: input.listingId, quantity: input.quantity, dropPriceCents: Math.round(input.dropPricePesos * 100) });
    return { ok: true, message: `${name} agregada al drop.` };
  });
}

export async function removeItemFromLoot(slug: string | null, itemId: string) {
  return withStore(slug, async ({ storeId, accountId }) => {
    await removeLootItem({ storeId, accountId }, itemId);
    return { ok: true, message: "Carta retirada; regresó al inventario." };
  });
}

export async function publishLoot(slug: string | null, eventId: string) {
  return withStore(slug, async ({ storeId, accountId }) => {
    await publishLootEvent({ storeId, accountId }, eventId);
    return { ok: true, message: "¡Drop publicado! Comparte el enlace en tus grupos." };
  });
}

export async function cancelLoot(slug: string | null, eventId: string) {
  return withStore(slug, async ({ storeId, accountId }) => {
    await cancelLootEvent({ storeId, accountId }, eventId);
    return { ok: true, message: "Drop cancelado; el stock regresó al inventario." };
  });
}
