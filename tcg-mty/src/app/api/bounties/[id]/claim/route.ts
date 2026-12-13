import type { NextRequest } from "next/server";
import { authorizeApi } from "@/lib/session";
import { claimBounty } from "@/lib/bounties";
import { handleApi, readJson } from "@/lib/api";

/** Atomic OPEN → CLAIMED. Body (optional): { asStore: true } for staff claiming for their store. Returns the deposit code (48 h). */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/bounties/[id]/claim">) {
  return handleApi(async () => {
    const user = await authorizeApi();
    const { id } = await ctx.params;
    const body = await readJson<{ asStore: boolean }>(request);
    return { claim: await claimBounty(user, id, { asStore: body.asStore === true }) };
  }, 201);
}
