import type { NextRequest } from "next/server";
import { authorizeApi } from "@/lib/session";
import { cancelTrade } from "@/lib/trades";
import { handleApi } from "@/lib/api";

/** Withdraws the caller's latest version before the other party answers. */
export async function POST(_request: NextRequest, ctx: RouteContext<"/api/trades/[id]/cancel">) {
  return handleApi(async () => {
    const user = await authorizeApi();
    const { id } = await ctx.params;
    return cancelTrade(user, id);
  });
}
