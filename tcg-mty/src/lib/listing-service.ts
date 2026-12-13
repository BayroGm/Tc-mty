import "server-only";
import { after } from "next/server";
import type { Condition, Finish, Language } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { DomainError, LedgerError } from "@/lib/ledger";
import { CONDITIONS, FINISHES, LANGUAGES, indexedPriceCents } from "@/lib/config";
import { referenceUsdCents } from "@/lib/listings";
import { resolveCatalogPrinting } from "@/lib/catalog-resolve";
import { getSettings } from "@/lib/settings";
import { evaluatePriceWatches } from "@/lib/price-watch";
import { SELLER_ROLES, hasRole, type CurrentUser } from "@/lib/session";

export type CreateListingInput = {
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
};

export type UpdateListingInput = {
  pricePesos?: number;
  indexPct?: number;
  quantity?: number;
  notes?: string | null;
  status?: "ACTIVE" | "PAUSED";
};

function schedulePriceWatchEvaluation(listingId: string) {
  after(async () => {
    try {
      const listing = await db.listing.findUnique({ where: { id: listingId }, include: { catalog: true } });
      if (listing) await evaluatePriceWatches(listing);
    } catch (error) {
      console.error("[price-watch]", listingId, error);
    }
  });
}

export async function createListingForUser(user: CurrentUser, input: CreateListingInput) {
  if (!hasRole(user, SELLER_ROLES)) throw new DomainError("Activa tu cuenta de vendedor en tu perfil para publicar.", 422);
  if (!LANGUAGES.includes(input.language as Language)) throw new LedgerError("Idioma inválido.");
  if (!CONDITIONS.includes(input.condition as Condition)) throw new LedgerError("Condición inválida.");
  if (!FINISHES.includes(input.finish as Finish)) throw new LedgerError("Acabado inválido.");
  const store = await db.store.findFirst({ where: { id: input.storeId, active: true } });
  if (!store) throw new LedgerError("Selecciona una tienda de entrega.");

  const settings = await getSettings();
  const { catalog, finishes } = await resolveCatalogPrinting(input);
  if (finishes && !finishes.includes(input.finish as Finish)) throw new LedgerError("Esa impresión no existe con ese acabado.");

  let priceCents: number;
  const indexPct = Math.round(Number(input.indexPct) || 100);
  if (input.pricingMode === "INDEXED_USD") {
    const ref = referenceUsdCents(catalog, input.finish);
    if (!ref) throw new LedgerError("Esta impresión no tiene precio USD de referencia; usa precio fijo en MXN.");
    if (!(indexPct >= 50 && indexPct <= 200)) throw new LedgerError("El índice debe estar entre 50% y 200%.");
    priceCents = indexedPriceCents(ref, settings.usdToMxnRate, indexPct);
  } else {
    if (!(input.pricePesos >= 5 && input.pricePesos <= 1_000_000)) throw new LedgerError("El precio debe estar entre $5 y $1,000,000 MXN.");
    priceCents = Math.round(input.pricePesos * 100);
  }

  const listing = await db.listing.create({
    data: {
      sellerId: user.id,
      catalogId: catalog.id,
      language: input.language as Language,
      condition: input.condition as Condition,
      finish: input.finish as Finish,
      pricingMode: input.pricingMode === "INDEXED_USD" ? "INDEXED_USD" : "FIXED_MXN",
      indexPct: input.pricingMode === "INDEXED_USD" ? indexPct : 100,
      priceCents,
      quantity: Math.min(Math.max(Math.floor(input.quantity) || 1, 1), 99),
      notes: input.notes?.trim().slice(0, 240) || null,
      preferredStoreId: store.id,
    },
    include: { catalog: true },
  });
  schedulePriceWatchEvaluation(listing.id);
  return listing;
}

/** Seller edits a P2P listing. Locked (trade custody) or QR-reserved listings can't change. */
export async function updateListingForUser(user: CurrentUser, listingId: string, input: UpdateListingInput) {
  const listing = await db.listing.findUnique({ where: { id: listingId }, include: { catalog: true, lockedByCheckout: true } });
  if (!listing || (listing.sellerId !== user.id && user.role !== "SUPER_ADMIN")) throw new DomainError("Publicación no encontrada.", 404);
  if (listing.officialStoreId) throw new DomainError("El inventario oficial se edita desde el portal de la tienda.", 422);
  if (listing.status === "LOCKED") throw new DomainError("Esta publicación está en custodia por un intercambio; no puede editarse.", 409);
  if (listing.lockedByCheckout && listing.lockedByCheckout.status === "OPEN" && listing.lockedByCheckout.expiresAt > new Date()) {
    throw new DomainError("Esta publicación está apartada en un QR de mesa; intenta cuando expire.", 409);
  }

  const data: { priceCents?: number; indexPct?: number; quantity?: number; notes?: string | null; status?: "ACTIVE" | "PAUSED" | "SOLD" } = {};
  if (input.pricePesos !== undefined) {
    if (listing.pricingMode !== "FIXED_MXN") throw new LedgerError("Esta publicación está indexada a USD; ajusta su índice en lugar del precio.");
    if (!(input.pricePesos >= 5 && input.pricePesos <= 1_000_000)) throw new LedgerError("El precio debe estar entre $5 y $1,000,000 MXN.");
    data.priceCents = Math.round(input.pricePesos * 100);
  }
  if (input.indexPct !== undefined) {
    if (listing.pricingMode !== "INDEXED_USD") throw new LedgerError("Solo las publicaciones indexadas a USD tienen índice.");
    const pct = Math.round(input.indexPct);
    if (!(pct >= 50 && pct <= 200)) throw new LedgerError("El índice debe estar entre 50% y 200%.");
    const ref = referenceUsdCents(listing.catalog, listing.finish);
    if (!ref) throw new LedgerError("Esta impresión no tiene precio USD de referencia.");
    data.indexPct = pct;
    data.priceCents = indexedPriceCents(ref, (await getSettings()).usdToMxnRate, pct);
  }
  if (input.quantity !== undefined) {
    const q = Math.floor(input.quantity);
    if (!Number.isInteger(q) || q < 0 || q > 99) throw new LedgerError("La cantidad debe estar entre 0 y 99.");
    data.quantity = q;
  }
  if (input.notes !== undefined) data.notes = input.notes?.trim().slice(0, 240) || null;
  if (input.status !== undefined) {
    if (input.status !== "ACTIVE" && input.status !== "PAUSED") throw new LedgerError("Estado inválido.");
    data.status = input.status;
  }
  const finalQuantity = data.quantity ?? listing.quantity;
  if (finalQuantity === 0) data.status = "SOLD";
  else if (data.status === undefined && listing.status === "SOLD" && data.quantity !== undefined) data.status = "ACTIVE";
  if (Object.keys(data).length === 0) throw new LedgerError("No hay cambios que guardar.");

  const updated = await db.listing.updateMany({ where: { id: listing.id, status: { not: "LOCKED" }, priceCents: listing.priceCents }, data });
  if (updated.count !== 1) throw new DomainError("La publicación cambió mientras la editabas; recarga e intenta de nuevo.", 409);
  const fresh = await db.listing.findUniqueOrThrow({ where: { id: listing.id }, include: { catalog: true } });

  const priceDropped = fresh.priceCents < listing.priceCents;
  const reactivated = fresh.status === "ACTIVE" && listing.status !== "ACTIVE";
  if (priceDropped || reactivated) schedulePriceWatchEvaluation(fresh.id);
  return { listing: fresh, priceDropped };
}
