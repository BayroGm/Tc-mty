import type { NextRequest } from "next/server";
import { authorizeApi } from "@/lib/session";
import { handleApi, readJson } from "@/lib/api";
import { placeBid } from "@/lib/auctions";

/** Body: { amountCents }. Must be ≥ currentBid + minIncrement (≥ startPrice on the first bid). Extends +2 min inside the last 2 min. */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/auctions/[id]/bid">) {
  return handleApi(async () => {
    const user = await authorizeApi();
    const { id } = await ctx.params;
    const body = await readJson<{ amountCents: number }>(request);
    const bid = await placeBid(user, id, Number(body.amountCents));
    return { bid: { id: bid.bidId, amountCents: bid.amountCents, endsAt: bid.endsAt.toISOString(), extended: bid.extended } };
  }, 201);
}
