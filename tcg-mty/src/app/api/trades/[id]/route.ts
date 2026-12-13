import type { NextRequest } from "next/server";
import { authorizeApi } from "@/lib/session";
import { sideOf, tradeForUser, viewerCodes } from "@/lib/trades";
import { handleApi } from "@/lib/api";
import { DomainError } from "@/lib/ledger";

/** Trade detail for a participant. Only the caller's own deposit/pickup codes are included. */
export async function GET(_request: NextRequest, ctx: RouteContext<"/api/trades/[id]">) {
  return handleApi(async () => {
    const user = await authorizeApi();
    const { id } = await ctx.params;
    const trade = await tradeForUser(id, user.id);
    if (!trade) throw new DomainError("Intercambio no encontrado.", 404);
    const side = sideOf(trade, user.id)!;
    const codes = viewerCodes(trade, side);
    const showDeposit = trade.status === "AWAITING_DEPOSITS" && !codes.deposited;
    const showPickup = ["READY_FOR_SWAP", "COMPLETED", "FAILED"].includes(trade.status) && !codes.pickedUp;
    return {
      trade: {
        id: trade.id,
        code: trade.code,
        status: trade.status,
        side,
        turn: trade.turn,
        revision: trade.revision,
        cashDeltaCents: trade.cashDeltaCents,
        feeCents: trade.feeCents,
        store: { id: trade.store.id, name: trade.store.name, address: trade.store.address },
        expiresAt: trade.expiresAt.toISOString(),
        depositDueAt: trade.depositDueAt?.toISOString() ?? null,
        pickupDueAt: trade.pickupDueAt?.toISOString() ?? null,
        failedSide: trade.failedSide,
        closedReason: trade.closedReason,
        items: trade.items.map((i) => ({
          listingId: i.listingId,
          side: i.side,
          quantity: i.quantity,
          unitPriceCents: i.unitPriceCents,
          name: i.listing.catalog.name,
          setCode: i.listing.catalog.setCode,
          condition: i.listing.condition,
        })),
        myDepositCode: showDeposit ? codes.depositCode : null,
        myPickupCode: showPickup ? codes.pickupCode : null,
        myPickupPin: showPickup ? codes.pickupPin : null,
        deposited: codes.deposited,
        otherDeposited: codes.otherDeposited,
      },
    };
  });
}
