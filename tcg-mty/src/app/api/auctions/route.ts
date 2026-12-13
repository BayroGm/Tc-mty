import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { authorizeApi } from "@/lib/session";
import { handleApi, readJson } from "@/lib/api";
import { createAuction, minNextBidCents, type CreateAuctionInput } from "@/lib/auctions";

/** Live and scheduled auctions (public). */
export async function GET() {
  return handleApi(async () => {
    const auctions = await db.auction.findMany({
      where: { status: { in: ["LIVE", "SCHEDULED"] } },
      orderBy: { endsAt: "asc" },
      take: 60,
      include: { store: { select: { name: true, slug: true } }, items: { include: { listing: { include: { catalog: true } } } } },
    });
    return {
      serverNow: new Date().toISOString(),
      auctions: auctions.map((a) => ({
        id: a.id,
        title: a.title,
        status: a.status,
        startsAt: a.startsAt.toISOString(),
        endsAt: a.endsAt.toISOString(),
        currentBidCents: a.currentBidCents,
        minNextBidCents: minNextBidCents(a),
        buyoutPriceCents: a.buyoutPriceCents,
        bidCount: a.bidCount,
        store: a.store,
        imageUrl: a.items[0]?.listing.catalog.imageUrl ?? null,
        cards: a.items.reduce((s, i) => s + i.quantity, 0),
      })),
    };
  });
}

/**
 * Creates an auction from the caller's active inventory (store staff: the official store inventory).
 * Body: { items: [{ listingId, quantity }], startPriceCents, minIncrementCents, buyoutPriceCents?, durationMinutes, storeId?, startsAt?, title?, description? }
 */
export async function POST(request: NextRequest) {
  return handleApi(async () => {
    const user = await authorizeApi(["SELLER", "STORE_STAFF", "SUPER_ADMIN"]);
    const body = await readJson<CreateAuctionInput>(request);
    const auction = await createAuction(user, {
      title: typeof body.title === "string" ? body.title : undefined,
      description: typeof body.description === "string" ? body.description : undefined,
      items: Array.isArray(body.items) ? body.items.map((i) => ({ listingId: String(i?.listingId ?? ""), quantity: Number(i?.quantity) })) : [],
      startPriceCents: Number(body.startPriceCents),
      minIncrementCents: Number(body.minIncrementCents),
      buyoutPriceCents: body.buyoutPriceCents == null ? null : Number(body.buyoutPriceCents),
      durationMinutes: Number(body.durationMinutes),
      storeId: typeof body.storeId === "string" ? body.storeId : undefined,
      startsAt: typeof body.startsAt === "string" ? body.startsAt : null,
    });
    return { auction: { id: auction.id, status: auction.status, endsAt: auction.endsAt.toISOString() } };
  }, 201);
}
