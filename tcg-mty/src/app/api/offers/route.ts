import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { authorizeApi } from "@/lib/session";
import { createOffer } from "@/lib/offers";
import { handleApi, readJson } from "@/lib/api";
import { LedgerError } from "@/lib/ledger";

/** Lists the caller's offers. `?role=buyer|seller` (default buyer). */
export async function GET(request: NextRequest) {
  return handleApi(async () => {
    const user = await authorizeApi();
    const role = request.nextUrl.searchParams.get("role") === "seller" ? "seller" : "buyer";
    const offers = await db.offer.findMany({
      where: role === "seller" ? { sellerId: user.id } : { buyerId: user.id },
      include: { items: { include: { listing: { include: { catalog: { select: { name: true, setCode: true, imageUrl: true } } } } } }, revisions: { orderBy: { createdAt: "asc" } } },
      orderBy: { updatedAt: "desc" },
      take: 100,
    });
    return { offers };
  });
}

/** Creates an offer: { items: [{ listingId, quantity }], offeredAmountCents, message? }. */
export async function POST(request: NextRequest) {
  return handleApi(async () => {
    const user = await authorizeApi();
    const body = await readJson<{ items: { listingId: string; quantity: number }[]; offeredAmountCents: number; message: string }>(request);
    if (!Array.isArray(body.items) || typeof body.offeredAmountCents !== "number") throw new LedgerError("Envía items y offeredAmountCents.");
    const items = body.items.map((i) => ({ listingId: String(i?.listingId ?? ""), quantity: Number(i?.quantity ?? 0) }));
    const offer = await createOffer(user, { items, amountCents: Math.round(body.offeredAmountCents), message: typeof body.message === "string" ? body.message : undefined });
    return { offer };
  }, 201);
}
