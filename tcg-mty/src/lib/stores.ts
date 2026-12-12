import "server-only";
import { db } from "@/lib/db";
import { LedgerError } from "@/lib/ledger";
import type { CurrentUser } from "@/lib/session";

/**
 * Every official store sells its own inventory through a dedicated "store account" user. That account owns
 * the store's listings, wallet, bank accounts and fiscal data, so revenue never lands in a staff member's
 * personal wallet and survives staff changes.
 */
export async function ensureStoreAccount(storeId: string) {
  const store = await db.store.findUnique({ where: { id: storeId }, include: { account: { include: { wallet: true } } } });
  if (!store) throw new LedgerError("Tienda no encontrada.");
  if (store.account) {
    if (!store.account.wallet) await db.wallet.create({ data: { userId: store.account.id } });
    return db.user.findUniqueOrThrow({ where: { id: store.account.id }, include: { wallet: true } });
  }
  return db.$transaction(async (tx) => {
    const account = await tx.user.create({
      data: {
        name: store.name,
        handle: `tienda-${store.slug}`.slice(0, 40),
        role: "SELLER",
        tagline: `Tienda oficial · ${store.zone}`,
        avatarColor: store.accent,
        sellerSince: new Date(),
        termsAcceptedAt: new Date(),
        wallet: { create: {} },
      },
    });
    const linked = await tx.store.updateMany({ where: { id: store.id, accountUserId: null }, data: { accountUserId: account.id } });
    if (linked.count !== 1) throw new LedgerError("La cuenta de la tienda se creó en paralelo; intenta de nuevo.");
    return tx.user.findUniqueOrThrow({ where: { id: account.id }, include: { wallet: true } });
  });
}

/** Resolves which store a staff member (own store) or super admin (any store by slug) is operating. */
export async function resolveManagedStore(user: CurrentUser, slug?: string | null) {
  if (user.role === "STORE_STAFF") {
    if (!user.storeId) throw new LedgerError("Tu cuenta de staff no está vinculada a una tienda.");
    const store = await db.store.findUnique({ where: { id: user.storeId } });
    if (!store) throw new LedgerError("Tienda no encontrada.");
    return store;
  }
  if (user.role === "SUPER_ADMIN") {
    const store = slug ? await db.store.findUnique({ where: { slug } }) : await db.store.findFirst({ where: { active: true }, orderBy: { name: "asc" } });
    if (!store) throw new LedgerError("Tienda no encontrada.");
    return store;
  }
  throw new LedgerError("Solo el staff de tienda puede usar el portal de tiendas.");
}
