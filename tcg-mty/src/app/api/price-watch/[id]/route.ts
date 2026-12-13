import type { NextRequest } from "next/server";
import { authorizeApi } from "@/lib/session";
import { deletePriceWatch, updatePriceWatch } from "@/lib/price-watch";
import { handleApi, readJson } from "@/lib/api";

/** Pauses/activates or edits the rule: { active?, targetPriceCents?, maxRefPct?, minCondition? }. */
export async function PATCH(request: NextRequest, ctx: RouteContext<"/api/price-watch/[id]">) {
  return handleApi(async () => {
    const user = await authorizeApi();
    const { id } = await ctx.params;
    const body = await readJson<{ active: boolean; targetPriceCents: number | null; maxRefPct: number | null; minCondition: string }>(request);
    const watch = await updatePriceWatch(user, id, {
      active: typeof body.active === "boolean" ? body.active : undefined,
      targetPriceCents: "targetPriceCents" in body ? (body.targetPriceCents ?? null) : undefined,
      maxRefPct: "maxRefPct" in body ? (body.maxRefPct ?? null) : undefined,
      minCondition: typeof body.minCondition === "string" ? body.minCondition : undefined,
    });
    return { watch: { id: watch.id, active: watch.active, targetPriceCents: watch.targetPriceCents, maxRefPct: watch.maxRefPct, minCondition: watch.minCondition } };
  });
}

export async function DELETE(_request: NextRequest, ctx: RouteContext<"/api/price-watch/[id]">) {
  return handleApi(async () => {
    const user = await authorizeApi();
    const { id } = await ctx.params;
    return deletePriceWatch(user, id);
  });
}
