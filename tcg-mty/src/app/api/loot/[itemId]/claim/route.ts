import { NextResponse } from "next/server";
import { AuthorizationError, authorizeApi } from "@/lib/session";
import { LootError, claimLootItem } from "@/lib/loot";
import { LedgerError } from "@/lib/ledger";

/** Atomically claims one unit of a drop item. 201 → 10-minute reservation · 409 sold out / not open · 429 duplicate in flight. */
export async function POST(_request: Request, ctx: RouteContext<"/api/loot/[itemId]/claim">) {
  try {
    const user = await authorizeApi();
    const { itemId } = await ctx.params;
    const claim = await claimLootItem(user, itemId);
    return NextResponse.json({ claim }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthorizationError) return NextResponse.json({ error: error.message }, { status: error.status });
    if (error instanceof LootError) return NextResponse.json({ error: error.message }, { status: error.status });
    if (error instanceof LedgerError) return NextResponse.json({ error: error.message }, { status: 422 });
    console.error("[loot-claim]", error);
    return NextResponse.json({ error: "Error interno." }, { status: 500 });
  }
}
