import "server-only";
import type { Condition, Finish, Game, Language, Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { DomainError, LedgerError } from "@/lib/ledger";
import { CONDITIONS, FINISHES, LANGUAGES, conditionsAtLeast, formatMXN, usdCentsToMxnCents } from "@/lib/config";
import { referenceUsdCents } from "@/lib/listings";
import { resolveCatalogPrinting } from "@/lib/catalog-resolve";
import { getSettings } from "@/lib/settings";
import { notifications, type NotificationInput } from "@/lib/notifications";
import type { CurrentUser } from "@/lib/session";

export const PRICE_WATCH_MAX_PER_USER = 50;
export const PRICE_WATCH_PCT_RANGE = { min: 10, max: 150 } as const;

export type PriceWatchInput = {
  game: string;
  externalId: string;
  name: string;
  anyPrinting?: boolean;
  minCondition: string;
  language: string | null;
  finish: string | null;
  targetPriceCents: number | null;
  maxRefPct: number | null;
};

function validateRule(input: { targetPriceCents: number | null; maxRefPct: number | null }) {
  const target = input.targetPriceCents === null || input.targetPriceCents === undefined ? null : Math.round(Number(input.targetPriceCents));
  const pct = input.maxRefPct === null || input.maxRefPct === undefined ? null : Math.round(Number(input.maxRefPct));
  if ((target === null) === (pct === null)) throw new LedgerError("Elige una regla: precio objetivo en MXN o porcentaje del precio de referencia.");
  if (target !== null && !(Number.isInteger(target) && target >= 100 && target <= 100_000_000)) throw new LedgerError("El precio objetivo debe estar entre $1 y $1,000,000 MXN.");
  if (pct !== null && !(Number.isInteger(pct) && pct >= PRICE_WATCH_PCT_RANGE.min && pct <= PRICE_WATCH_PCT_RANGE.max)) {
    throw new LedgerError(`El porcentaje debe estar entre ${PRICE_WATCH_PCT_RANGE.min}% y ${PRICE_WATCH_PCT_RANGE.max}% del precio de referencia.`);
  }
  return { targetPriceCents: target, maxRefPct: pct };
}

export async function createPriceWatch(user: CurrentUser, input: PriceWatchInput) {
  if (!CONDITIONS.includes(input.minCondition as Condition)) throw new LedgerError("Condición mínima inválida.");
  if (input.language !== null && !LANGUAGES.includes(input.language as Language)) throw new LedgerError("Idioma inválido.");
  if (input.finish !== null && !FINISHES.includes(input.finish as Finish)) throw new LedgerError("Acabado inválido.");
  const rule = validateRule(input);
  const count = await db.priceWatch.count({ where: { userId: user.id } });
  if (count >= PRICE_WATCH_MAX_PER_USER) throw new LedgerError(`Puedes tener hasta ${PRICE_WATCH_MAX_PER_USER} alertas. Elimina alguna para crear otra.`);
  const { catalog } = await resolveCatalogPrinting(input);
  if (rule.maxRefPct !== null && !referenceUsdCents(catalog, input.finish ?? "NORMAL")) {
    throw new LedgerError("Esta impresión no tiene precio USD de referencia; usa un precio objetivo en MXN.");
  }
  const watch = await db.priceWatch.create({
    data: {
      userId: user.id,
      catalogId: catalog.id,
      anyPrinting: Boolean(input.anyPrinting),
      minCondition: input.minCondition as Condition,
      language: (input.language as Language | null) ?? null,
      finish: (input.finish as Finish | null) ?? null,
      ...rule,
    },
    include: { catalog: true },
  });
  const existing = await db.listing.findMany({ where: matchingListingsWhere(watch, user.id), include: { catalog: true }, orderBy: { priceCents: "asc" }, take: 20 });
  const settings = await getSettings();
  const matches = existing.filter((l) => thresholdFor(watch, l.catalog, l.finish, settings.usdToMxnRate) !== null && l.priceCents <= thresholdFor(watch, l.catalog, l.finish, settings.usdToMxnRate)!);
  return { watch, currentMatches: matches.length, cheapest: matches[0] ?? null };
}

export async function updatePriceWatch(user: CurrentUser, watchId: string, input: { active?: boolean; targetPriceCents?: number | null; maxRefPct?: number | null; minCondition?: string }) {
  const watch = await db.priceWatch.findUnique({ where: { id: watchId } });
  if (!watch || watch.userId !== user.id) throw new DomainError("Alerta no encontrada.", 404);
  const data: Prisma.PriceWatchUpdateInput = {};
  if (typeof input.active === "boolean") data.active = input.active;
  if (input.targetPriceCents !== undefined || input.maxRefPct !== undefined) {
    Object.assign(data, validateRule({ targetPriceCents: input.targetPriceCents ?? null, maxRefPct: input.maxRefPct ?? null }));
  }
  if (input.minCondition !== undefined) {
    if (!CONDITIONS.includes(input.minCondition as Condition)) throw new LedgerError("Condición mínima inválida.");
    data.minCondition = input.minCondition as Condition;
  }
  return db.priceWatch.update({ where: { id: watch.id }, data, include: { catalog: true } });
}

export async function deletePriceWatch(user: CurrentUser, watchId: string) {
  const deleted = await db.priceWatch.deleteMany({ where: { id: watchId, userId: user.id } });
  if (deleted.count !== 1) throw new DomainError("Alerta no encontrada.", 404);
  return { ok: true as const };
}

type WatchRule = { targetPriceCents: number | null; maxRefPct: number | null };
type CatalogRef = { refPriceUsdCents: number | null; refPriceFoilUsdCents: number | null };

/** Max MXN cents a listing may cost to trigger the watch, or null when the rule can't be evaluated. */
export function thresholdFor(watch: WatchRule, catalog: CatalogRef, finish: string, rate: number) {
  if (watch.targetPriceCents !== null) return watch.targetPriceCents;
  if (watch.maxRefPct === null) return null;
  const ref = referenceUsdCents(catalog, finish);
  if (!ref) return null;
  return Math.round((usdCentsToMxnCents(ref, rate) * watch.maxRefPct) / 100);
}

function matchingListingsWhere(
  watch: { catalogId: string; anyPrinting: boolean; minCondition: string; language: string | null; finish: string | null; catalog: { game: string; name: string } },
  ownerId: string,
): Prisma.ListingWhereInput {
  return {
    status: "ACTIVE",
    quantity: { gt: 0 },
    sellerId: { not: ownerId },
    condition: { in: conditionsAtLeast(watch.minCondition) },
    ...(watch.language ? { language: watch.language as Language } : {}),
    ...(watch.finish ? { finish: watch.finish as Finish } : {}),
    ...(watch.anyPrinting ? { catalog: { game: watch.catalog.game as Game, name: watch.catalog.name } } : { catalogId: watch.catalogId }),
  };
}

type EvaluableListing = {
  id: string;
  sellerId: string;
  status: string;
  quantity: number;
  priceCents: number;
  condition: string;
  language: string;
  finish: string;
  catalogId: string;
  catalog: { id: string; game: string; name: string; setCode: string; refPriceUsdCents: number | null; refPriceFoilUsdCents: number | null };
};

/**
 * Notifies every active watch that the listing now satisfies. Each (watch, listing) pair notifies once,
 * and again only if the price drops below the last notified price.
 */
export async function evaluatePriceWatches(listing: EvaluableListing) {
  if (listing.status !== "ACTIVE" || listing.quantity <= 0) return { notified: 0 };
  const settings = await getSettings();
  const watches = await db.priceWatch.findMany({
    where: {
      active: true,
      userId: { not: listing.sellerId },
      minCondition: { in: CONDITIONS.filter((c) => conditionsAtLeast(c).includes(listing.condition as Condition)) },
      AND: [
        { OR: [{ language: null }, { language: listing.language as Language }] },
        { OR: [{ finish: null }, { finish: listing.finish as Finish }] },
        { OR: [{ catalogId: listing.catalogId }, { anyPrinting: true, catalog: { game: listing.catalog.game as Game, name: listing.catalog.name } }] },
      ],
      user: { suspendedAt: null },
    },
    include: { hits: { where: { listingId: listing.id } } },
  });

  const outbox: NotificationInput[] = [];
  for (const watch of watches) {
    const threshold = thresholdFor(watch, listing.catalog, listing.finish, settings.usdToMxnRate);
    if (threshold === null || listing.priceCents > threshold) continue;
    const previous = watch.hits[0];
    if (previous && previous.priceCents <= listing.priceCents) continue;
    await db.priceWatchHit.upsert({
      where: { watchId_listingId: { watchId: watch.id, listingId: listing.id } },
      create: { watchId: watch.id, listingId: listing.id, priceCents: listing.priceCents },
      update: { priceCents: listing.priceCents },
    });
    await db.priceWatch.update({ where: { id: watch.id }, data: { lastTriggeredAt: new Date(), triggerCount: { increment: 1 } } });
    outbox.push({
      userId: watch.userId,
      event: "PRICE_WATCH_HIT",
      title: `🔔 ${listing.catalog.name} a ${formatMXN(listing.priceCents)}`,
      body: `${listing.condition} · ${listing.catalog.setCode} cumple tu alerta (máx. ${formatMXN(threshold)}). Cómprala antes que alguien más.`,
      href: `/comprar/${listing.id}`,
      data: { listingId: listing.id, priceCents: listing.priceCents },
    });
  }
  await notifications.notify(outbox);
  return { notified: outbox.length };
}

/** Evaluates a batch (store imports, FX re-pricing). Failures never block the caller. */
export async function evaluatePriceWatchesFor(listingIds: string[]) {
  if (listingIds.length === 0) return { notified: 0 };
  const listings = await db.listing.findMany({ where: { id: { in: listingIds } }, include: { catalog: true } });
  let notified = 0;
  for (const l of listings) {
    try {
      notified += (await evaluatePriceWatches(l)).notified;
    } catch (error) {
      console.error("[price-watch]", l.id, error);
    }
  }
  return { notified };
}

export async function watchesForUser(userId: string) {
  const settings = await getSettings();
  const watches = await db.priceWatch.findMany({
    where: { userId },
    include: { catalog: true, hits: { include: { listing: { include: { catalog: true, preferredStore: true } } }, orderBy: { updatedAt: "desc" }, take: 5 } },
    orderBy: [{ active: "desc" }, { createdAt: "desc" }],
  });
  const result = [];
  for (const w of watches) {
    const live = await db.listing.findFirst({ where: matchingListingsWhere(w, userId), include: { catalog: true }, orderBy: { priceCents: "asc" } });
    const threshold = thresholdFor(w, w.catalog, w.finish ?? "NORMAL", settings.usdToMxnRate);
    result.push({ ...w, threshold, cheapest: live, cheapestMatches: Boolean(live && threshold !== null && live.priceCents <= threshold) });
  }
  return result;
}
