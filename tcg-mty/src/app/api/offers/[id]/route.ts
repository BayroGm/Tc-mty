import type { NextRequest } from "next/server";
import { authorizeApi } from "@/lib/session";
import { respondToOffer, type OfferResponse } from "@/lib/offers";
import { handleApi, readJson } from "@/lib/api";
import { LedgerError } from "@/lib/ledger";

/** Responds to an offer: { action: "ACCEPT" | "REJECT" | "WITHDRAW" } or { action: "COUNTER", offeredAmountCents, message? }. */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/offers/[id]">) {
  return handleApi(async () => {
    const user = await authorizeApi();
    const { id } = await ctx.params;
    const body = await readJson<{ action: string; offeredAmountCents: number; message: string }>(request);
    let response: OfferResponse;
    switch (body.action) {
      case "ACCEPT":
      case "WITHDRAW":
        response = { action: body.action };
        break;
      case "REJECT":
        response = { action: "REJECT", message: typeof body.message === "string" ? body.message : undefined };
        break;
      case "COUNTER":
        if (typeof body.offeredAmountCents !== "number") throw new LedgerError("Envía offeredAmountCents para contraofertar.");
        response = { action: "COUNTER", amountCents: Math.round(body.offeredAmountCents), message: typeof body.message === "string" ? body.message : undefined };
        break;
      default:
        throw new LedgerError("Acción inválida. Usa ACCEPT, REJECT, COUNTER o WITHDRAW.");
    }
    return respondToOffer(user, id, response);
  });
}
