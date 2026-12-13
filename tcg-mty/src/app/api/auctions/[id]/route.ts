import { NextResponse } from "next/server";
import { getOptionalUser } from "@/lib/session";
import { auctionSnapshot } from "@/lib/auctions";

/** Snapshot of an auction (polling fallback for the live stream). */
export async function GET(_request: Request, ctx: RouteContext<"/api/auctions/[id]">) {
  const { id } = await ctx.params;
  const user = await getOptionalUser();
  const snapshot = await auctionSnapshot(id, user?.id ?? null);
  if (!snapshot) return NextResponse.json({ error: "Subasta no encontrada." }, { status: 404 });
  return NextResponse.json(snapshot, { headers: { "Cache-Control": "no-store" } });
}
