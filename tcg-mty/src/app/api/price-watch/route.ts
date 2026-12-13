import type { NextRequest } from "next/server";
import { authorizeApi } from "@/lib/session";
import { createPriceWatch, watchesForUser, type PriceWatchInput } from "@/lib/price-watch";
import { handleApi, readJson } from "@/lib/api";
import { LedgerError } from "@/lib/ledger";

/** Lists the caller's alerts with the current cheapest matching listing. */
export async function GET() {
  return handleApi(async () => {
    const user = await authorizeApi();
    const watches = await watchesForUser(user.id);
    return {
      watches: watches.map((w) => ({
        id: w.id,
        active: w.active,
        card: { name: w.catalog.name, setCode: w.catalog.setCode, game: w.catalog.game, imageUrl: w.catalog.imageUrl },
        anyPrinting: w.anyPrinting,
        minCondition: w.minCondition,
        language: w.language,
        finish: w.finish,
        targetPriceCents: w.targetPriceCents,
        maxRefPct: w.maxRefPct,
        thresholdCents: w.threshold,
        triggerCount: w.triggerCount,
        cheapest: w.cheapest ? { listingId: w.cheapest.id, priceCents: w.cheapest.priceCents, condition: w.cheapest.condition, matches: w.cheapestMatches } : null,
      })),
    };
  });
}

/**
 * Creates an alert: { game, externalId, name, anyPrinting?, minCondition, language|null, finish|null,
 * targetPriceCents | maxRefPct } — exactly one rule.
 */
export async function POST(request: NextRequest) {
  return handleApi(async () => {
    const user = await authorizeApi();
    const body = await readJson<PriceWatchInput>(request);
    if (typeof body.game !== "string" || typeof body.externalId !== "string" || typeof body.name !== "string") throw new LedgerError("Selecciona la carta del catálogo.");
    const result = await createPriceWatch(user, {
      game: body.game,
      externalId: body.externalId,
      name: body.name,
      anyPrinting: body.anyPrinting === true,
      minCondition: typeof body.minCondition === "string" ? body.minCondition : "LP",
      language: typeof body.language === "string" ? body.language : null,
      finish: typeof body.finish === "string" ? body.finish : null,
      targetPriceCents: typeof body.targetPriceCents === "number" ? body.targetPriceCents : null,
      maxRefPct: typeof body.maxRefPct === "number" ? body.maxRefPct : null,
    });
    return {
      watch: { id: result.watch.id, card: result.watch.catalog.name },
      currentMatches: result.currentMatches,
      cheapest: result.cheapest ? { listingId: result.cheapest.id, priceCents: result.cheapest.priceCents } : null,
    };
  }, 201);
}
