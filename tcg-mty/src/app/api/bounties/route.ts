import type { NextRequest } from "next/server";
import { authorizeApi } from "@/lib/session";
import { bountyBoard, createBounty, type CreateBountyInput } from "@/lib/bounties";
import { handleApi, readJson } from "@/lib/api";
import { LedgerError } from "@/lib/ledger";
import { GAMES, type GameId } from "@/lib/config";

/** Public board of OPEN bounties. Filters: ?game=&q=&min=&max= (MXN) &sort=reward|recent|ending */
export async function GET(request: NextRequest) {
  return handleApi(async () => {
    const p = request.nextUrl.searchParams;
    const game = p.get("game");
    const sort = p.get("sort");
    const bounties = await bountyBoard({
      game: game && GAMES.includes(game as GameId) ? game : undefined,
      q: p.get("q")?.trim().slice(0, 80) || undefined,
      minRewardCents: Number(p.get("min")) > 0 ? Math.round(Number(p.get("min")) * 100) : undefined,
      maxRewardCents: Number(p.get("max")) > 0 ? Math.round(Number(p.get("max")) * 100) : undefined,
      sort: sort === "recent" || sort === "ending" ? sort : "reward",
    });
    return {
      bounties: bounties.map((b) => ({
        id: b.id,
        code: b.code,
        card: { name: b.catalog.name, game: b.catalog.game, setCode: b.catalog.setCode, setName: b.catalog.setName, imageUrl: b.catalog.imageUrl },
        minCondition: b.minCondition,
        language: b.language,
        finish: b.finish,
        rewardCents: b.rewardCents,
        store: { id: b.store.id, name: b.store.name, zone: b.store.zone },
        expiresAt: b.expiresAt.toISOString(),
        createdAt: b.createdAt.toISOString(),
      })),
    };
  });
}

/**
 * Creates a bounty and holds the reward from the wallet (BOUNTY_HOLD):
 * { game, externalId, name, minCondition, language|null, finish|null, rewardCents, storeId, validityDays, note? }
 */
export async function POST(request: NextRequest) {
  return handleApi(async () => {
    const user = await authorizeApi();
    const body = await readJson<CreateBountyInput>(request);
    if (typeof body.game !== "string" || typeof body.externalId !== "string" || typeof body.name !== "string") throw new LedgerError("Selecciona la carta del catálogo.");
    if (typeof body.rewardCents !== "number" || typeof body.storeId !== "string" || typeof body.validityDays !== "number") throw new LedgerError("Faltan recompensa, tienda o vigencia.");
    const bounty = await createBounty(user, {
      game: body.game,
      externalId: body.externalId,
      name: body.name,
      minCondition: typeof body.minCondition === "string" ? body.minCondition : "LP",
      language: typeof body.language === "string" ? body.language : null,
      finish: typeof body.finish === "string" ? body.finish : null,
      rewardCents: body.rewardCents,
      storeId: body.storeId,
      validityDays: body.validityDays,
      note: typeof body.note === "string" ? body.note : null,
    });
    return { bounty: { id: bounty.id, code: bounty.code, status: bounty.status, rewardCents: bounty.rewardCents, expiresAt: bounty.expiresAt.toISOString() } };
  }, 201);
}
