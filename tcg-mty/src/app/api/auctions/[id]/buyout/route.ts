import type { NextRequest } from "next/server";
import { authorizeApi } from "@/lib/session";
import { handleApi, readJson } from "@/lib/api";
import { buyoutAuction } from "@/lib/auctions";

/** Closes the auction at the buyout price for the caller. Body: { payWithWallet?: boolean }. */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/auctions/[id]/buyout">) {
  return handleApi(async () => {
    const user = await authorizeApi();
    const { id } = await ctx.params;
    const body = await readJson<{ payWithWallet: boolean }>(request);
    return buyoutAuction(user, id, body.payWithWallet === true);
  });
}
