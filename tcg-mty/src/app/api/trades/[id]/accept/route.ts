import type { NextRequest } from "next/server";
import { authorizeApi } from "@/lib/session";
import { acceptTrade } from "@/lib/trades";
import { handleApi, readJson } from "@/lib/api";

/**
 * Accepts the current revision ({ expectedRevision } guards against accepting a changed offer).
 * Locks every listing, holds the cash (TRADE_HOLD) and both fees, and issues the 72 h deposit codes.
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/trades/[id]/accept">) {
  return handleApi(async () => {
    const user = await authorizeApi();
    const { id } = await ctx.params;
    const body = await readJson<{ expectedRevision: number }>(request);
    return acceptTrade(user, id, typeof body.expectedRevision === "number" ? body.expectedRevision : undefined);
  });
}
