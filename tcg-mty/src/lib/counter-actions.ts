"use server";

import { refresh } from "next/cache";
import type { TradeSide } from "@/generated/prisma/client";
import { LedgerError } from "@/lib/ledger";
import { COUNTER_ROLES, getCurrentUser, hasRole } from "@/lib/session";
import { parseScannedCode } from "@/lib/codes";
import { bountyCounterLookup, confirmBountyDeposit, confirmBountyPickup, rejectBountyDeposit, type BountyCounterView } from "@/lib/bounties";
import { confirmTradeDeposit, confirmTradePickup, rejectTradeDeposit, tradeCounterLookup } from "@/lib/trades";

export type CounterActionResult = { ok: boolean; message: string };
export type TradeCounterView = Awaited<ReturnType<typeof tradeCounterLookup>>;

async function staff() {
  const user = await getCurrentUser();
  if (!hasRole(user, COUNTER_ROLES)) throw new LedgerError("Solo el staff de tienda o el Super Admin pueden usar el mostrador.");
  if (user.role === "STORE_STAFF" && !user.storeId) throw new LedgerError("Tu cuenta de staff no está vinculada a ninguna tienda.");
  return user;
}

async function run(fn: () => Promise<CounterActionResult>): Promise<CounterActionResult> {
  try {
    const result = await fn();
    refresh();
    return result;
  } catch (error) {
    if (error instanceof LedgerError) return { ok: false, message: error.message };
    throw error;
  }
}

function isSide(side: string): side is TradeSide {
  return side === "INITIATOR" || side === "COUNTERPARTY";
}

/* ---------------- Bounties ---------------- */

export async function lookupBountyCode(raw: string): Promise<({ ok: true } & BountyCounterView) | { ok: false; message: string }> {
  try {
    const user = await staff();
    return { ok: true, ...(await bountyCounterLookup(user, parseScannedCode(raw))) };
  } catch (error) {
    if (error instanceof LedgerError) return { ok: false, message: error.message };
    throw error;
  }
}

export async function receiveBounty(bountyId: string, delivered: { condition: string; language: string; finish: string }) {
  return run(async () => confirmBountyDeposit(await staff(), bountyId, delivered));
}

export async function refuseBounty(bountyId: string, reason: string) {
  return run(async () => rejectBountyDeposit(await staff(), bountyId, reason));
}

export async function deliverBounty(bountyId: string, pin: string) {
  return run(async () => confirmBountyPickup(await staff(), bountyId, pin));
}

/* ---------------- Trades ---------------- */

export async function lookupTradeCode(raw: string): Promise<({ ok: true } & TradeCounterView) | { ok: false; message: string }> {
  try {
    const user = await staff();
    return { ok: true, ...(await tradeCounterLookup(user, parseScannedCode(raw))) };
  } catch (error) {
    if (error instanceof LedgerError) return { ok: false, message: error.message };
    throw error;
  }
}

export async function receiveTradeLot(tradeId: string, side: string) {
  return run(async () => {
    if (!isSide(side)) throw new LedgerError("Lado inválido.");
    return confirmTradeDeposit(await staff(), tradeId, side);
  });
}

export async function refuseTradeLot(tradeId: string, side: string, reason: string) {
  return run(async () => {
    if (!isSide(side)) throw new LedgerError("Lado inválido.");
    return rejectTradeDeposit(await staff(), tradeId, side, reason);
  });
}

export async function deliverTradeLot(tradeId: string, side: string, pin: string) {
  return run(async () => {
    if (!isSide(side)) throw new LedgerError("Lado inválido.");
    return confirmTradePickup(await staff(), tradeId, side, pin);
  });
}
