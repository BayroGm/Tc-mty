import "server-only";
import { db } from "@/lib/db";

export const DEFAULT_SETTINGS = {
  usdToMxnRate: 18.2,
  escrowFeeBps: 600,
  qrFeeBps: 350,
  isrWithholdingBps: 100,
  isrWithholdingNoRfcBps: 2000,
  ivaWithholdingBps: 0,
  checkoutTtlMinutes: 1440,
  minTopUpCents: 5000,
  depositDeadlineHours: 72,
  pickupWindowHours: 168,
  qrCheckoutTtlMinutes: 30,
  minPayoutCents: 20000,
  tradeFeeCents: 2500,
};

export async function getSettings() {
  const existing = await db.systemSettings.findUnique({ where: { id: 1 } });
  if (existing) return existing;
  return db.systemSettings.create({ data: { id: 1, ...DEFAULT_SETTINGS } });
}

export type Settings = Awaited<ReturnType<typeof getSettings>>;
