import type { NextRequest } from "next/server";
import { SELLER_ROLES, authorizeApi } from "@/lib/session";
import { createListingForUser, type CreateListingInput } from "@/lib/listing-service";
import { handleApi, readJson } from "@/lib/api";
import { LedgerError } from "@/lib/ledger";

/**
 * Publishes a P2P listing (same rules as the publish form) and evaluates price alerts:
 * { game, externalId, name, language, condition, finish, pricingMode, pricePesos, indexPct, quantity, storeId, notes }
 */
export async function POST(request: NextRequest) {
  return handleApi(async () => {
    const user = await authorizeApi(SELLER_ROLES);
    const b = await readJson<CreateListingInput>(request);
    const text = (v: unknown, field: string) => {
      if (typeof v !== "string" || !v) throw new LedgerError(`Falta el campo ${field}.`);
      return v;
    };
    const listing = await createListingForUser(user, {
      game: text(b.game, "game"),
      externalId: text(b.externalId, "externalId"),
      name: text(b.name, "name"),
      language: text(b.language, "language"),
      condition: text(b.condition, "condition"),
      finish: text(b.finish, "finish"),
      pricingMode: b.pricingMode === "INDEXED_USD" ? "INDEXED_USD" : "FIXED_MXN",
      pricePesos: Number(b.pricePesos ?? 0),
      indexPct: Number(b.indexPct ?? 100),
      quantity: Number(b.quantity ?? 1),
      storeId: text(b.storeId, "storeId"),
      notes: typeof b.notes === "string" ? b.notes : "",
    });
    return { listing: { id: listing.id, priceCents: listing.priceCents, status: listing.status, card: listing.catalog.name } };
  }, 201);
}
