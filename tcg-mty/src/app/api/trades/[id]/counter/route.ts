import type { NextRequest } from "next/server";
import { authorizeApi } from "@/lib/session";
import { counterTrade, type TradeLine } from "@/lib/trades";
import { handleApi, readJson } from "@/lib/api";
import { LedgerError } from "@/lib/ledger";

function lines(value: unknown): TradeLine[] {
  if (!Array.isArray(value)) throw new LedgerError("Envía las cartas como [{ listingId, quantity }].");
  return value.map((v) => ({ listingId: String((v as TradeLine)?.listingId ?? ""), quantity: Number((v as TradeLine)?.quantity ?? 1) }));
}

/**
 * Counter-proposal with absolute sides:
 * { initiatorItems, counterpartyItems, cashDeltaCents, storeId?, message?, expectedRevision }
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/trades/[id]/counter">) {
  return handleApi(async () => {
    const user = await authorizeApi();
    const { id } = await ctx.params;
    const body = await readJson<{ initiatorItems: TradeLine[]; counterpartyItems: TradeLine[]; cashDeltaCents: number; storeId: string; message: string; expectedRevision: number }>(request);
    return counterTrade(user, id, {
      initiatorItems: lines(body.initiatorItems),
      counterpartyItems: lines(body.counterpartyItems),
      cashDeltaCents: Number(body.cashDeltaCents ?? 0),
      storeId: typeof body.storeId === "string" ? body.storeId : "",
      message: typeof body.message === "string" ? body.message : null,
      expectedRevision: typeof body.expectedRevision === "number" ? body.expectedRevision : undefined,
    });
  });
}
