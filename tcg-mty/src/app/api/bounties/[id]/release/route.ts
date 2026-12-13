import type { NextRequest } from "next/server";
import { authorizeApi } from "@/lib/session";
import { abandonBountyClaim } from "@/lib/bounties";
import { handleApi } from "@/lib/api";

/** The hunter gives the claim back before depositing; the bounty reopens (or expires and refunds). */
export async function POST(_request: NextRequest, ctx: RouteContext<"/api/bounties/[id]/release">) {
  return handleApi(async () => {
    const user = await authorizeApi();
    const { id } = await ctx.params;
    return abandonBountyClaim(user, id);
  });
}
