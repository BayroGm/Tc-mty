import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { indexedPriceCents } from "@/lib/config";

/** A listing is free when it has no lock, or its QR checkout is no longer open/valid. */
export function unlockedListingWhere(now: Date): Prisma.ListingWhereInput {
  return {
    OR: [{ lockedByCheckoutId: null }, { lockedByCheckout: { is: { OR: [{ status: { not: "OPEN" } }, { expiresAt: { lte: now } }] } } }],
  };
}

export function referenceUsdCents(catalog: { refPriceUsdCents: number | null; refPriceFoilUsdCents: number | null }, finish: string) {
  return finish === "FOIL" ? (catalog.refPriceFoilUsdCents ?? catalog.refPriceUsdCents) : (catalog.refPriceUsdCents ?? catalog.refPriceFoilUsdCents);
}

/** Re-prices every active INDEXED_USD listing with the given exchange rate. Returns how many changed; price drops are evaluated against price alerts. */
export async function recomputeIndexedListings(rate: number) {
  const listings = await db.listing.findMany({ where: { pricingMode: "INDEXED_USD", status: "ACTIVE" }, include: { catalog: true } });
  let changed = 0;
  const dropped: string[] = [];
  for (const l of listings) {
    const ref = referenceUsdCents(l.catalog, l.finish);
    if (!ref) continue;
    const price = indexedPriceCents(ref, rate, l.indexPct);
    if (price !== l.priceCents) {
      await db.listing.update({ where: { id: l.id }, data: { priceCents: price } });
      if (price < l.priceCents) dropped.push(l.id);
      changed++;
    }
  }
  if (dropped.length) {
    const { evaluatePriceWatchesFor } = await import("@/lib/price-watch");
    await evaluatePriceWatchesFor(dropped);
  }
  return changed;
}
