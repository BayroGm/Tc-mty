import type { NextRequest } from "next/server";
import { authorizeApi } from "@/lib/session";
import { rejectTrade } from "@/lib/trades";
import { handleApi } from "@/lib/api";

/** Rejects the proposal when it is the caller's turn to answer. */
export async function POST(_request: NextRequest, ctx: RouteContext<"/api/trades/[id]/reject">) {
  return handleApi(async () => {
    const user = await authorizeApi();
    const { id } = await ctx.params;
    return rejectTrade(user, id);
  });
}
