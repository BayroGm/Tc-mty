import type { NextRequest } from "next/server";
import { authorizeApi } from "@/lib/session";
import { proposeTrade, sideOf, tradesForUser, type TradeLine } from "@/lib/trades";
import { handleApi, readJson } from "@/lib/api";
import { LedgerError } from "@/lib/ledger";

function lines(value: unknown): TradeLine[] {
  if (!Array.isArray(value)) throw new LedgerError("Envía las cartas como [{ listingId, quantity }].");
  return value.map((v) => ({ listingId: String((v as TradeLine)?.listingId ?? ""), quantity: Number((v as TradeLine)?.quantity ?? 1) }));
}

/** Lists the caller's trades (both roles). */
export async function GET() {
  return handleApi(async () => {
    const user = await authorizeApi();
    const trades = await tradesForUser(user.id);
    return {
      trades: trades.map((t) => ({
        id: t.id,
        code: t.code,
        status: t.status,
        side: sideOf(t, user.id),
        myTurn: (t.status === "PROPOSED" || t.status === "COUNTERED") && t.turn === sideOf(t, user.id),
        cashDeltaCents: t.cashDeltaCents,
        store: t.store.name,
        expiresAt: t.expiresAt.toISOString(),
        depositDueAt: t.depositDueAt?.toISOString() ?? null,
        items: t.items.map((i) => ({ side: i.side, quantity: i.quantity, name: i.listing.catalog.name, setCode: i.listing.catalog.setCode })),
      })),
    };
  });
}

/**
 * Proposes a trade:
 * { counterpartyId, offered: [{ listingId, quantity }], requested: [{ listingId, quantity }], cashDeltaCents, storeId, message? }
 * cashDeltaCents > 0 means the initiator pays; < 0 means the counterparty pays.
 */
export async function POST(request: NextRequest) {
  return handleApi(async () => {
    const user = await authorizeApi();
    const body = await readJson<{ counterpartyId: string; offered: TradeLine[]; requested: TradeLine[]; cashDeltaCents: number; storeId: string; message: string }>(request);
    if (typeof body.counterpartyId !== "string" || typeof body.storeId !== "string") throw new LedgerError("Faltan la contraparte o la tienda.");
    const trade = await proposeTrade(user, {
      counterpartyId: body.counterpartyId,
      offered: lines(body.offered),
      requested: lines(body.requested),
      cashDeltaCents: Number(body.cashDeltaCents ?? 0),
      storeId: body.storeId,
      message: typeof body.message === "string" ? body.message : null,
    });
    return { trade: { id: trade.id, code: trade.code, status: trade.status, expiresAt: trade.expiresAt.toISOString() } };
  }, 201);
}
