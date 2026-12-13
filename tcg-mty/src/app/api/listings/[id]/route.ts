import type { NextRequest } from "next/server";
import { authorizeApi } from "@/lib/session";
import { updateListingForUser, type UpdateListingInput } from "@/lib/listing-service";
import { handleApi, readJson } from "@/lib/api";

/** Edits the caller's listing: { pricePesos?, indexPct?, quantity?, notes?, status?: "ACTIVE" | "PAUSED" }. Price drops trigger price alerts. */
export async function PATCH(request: NextRequest, ctx: RouteContext<"/api/listings/[id]">) {
  return handleApi(async () => {
    const user = await authorizeApi();
    const { id } = await ctx.params;
    const b = await readJson<UpdateListingInput>(request);
    const { listing, priceDropped } = await updateListingForUser(user, id, {
      pricePesos: typeof b.pricePesos === "number" ? b.pricePesos : undefined,
      indexPct: typeof b.indexPct === "number" ? b.indexPct : undefined,
      quantity: typeof b.quantity === "number" ? b.quantity : undefined,
      notes: typeof b.notes === "string" || b.notes === null ? b.notes : undefined,
      status: b.status === "ACTIVE" || b.status === "PAUSED" ? b.status : undefined,
    });
    return { listing: { id: listing.id, priceCents: listing.priceCents, quantity: listing.quantity, status: listing.status }, priceDropped };
  });
}
