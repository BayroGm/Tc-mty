import "server-only";
import type { Prisma } from "@/generated/prisma/client";

type Tx = Prisma.TransactionClient;

export const REPUTATION_MAX = 100;
export const MIN_REPUTATION_TO_CLAIM = 40;
export const MIN_REPUTATION_TO_TRADE = 30;
export const BOUNTY_NO_SHOW_PENALTY = 10;
export const BOUNTY_ABANDON_PENALTY = 5;
export const TRADE_NO_SHOW_PENALTY = 15;
export const COMPLETION_BONUS = 2;

/** Lowers reputation (floored at 0) and counts a no-show against the user. */
export async function penalizeNoShow(tx: Tx, userId: string, points: number) {
  await tx.$executeRaw`UPDATE "users" SET "reputation" = GREATEST(0, "reputation" - ${points}), "no_show_count" = "no_show_count" + 1 WHERE "id" = ${userId}`;
}

/** Lowers reputation without counting a no-show (e.g. voluntarily abandoning a claim). */
export async function lowerReputation(tx: Tx, userId: string, points: number) {
  await tx.$executeRaw`UPDATE "users" SET "reputation" = GREATEST(0, "reputation" - ${points}) WHERE "id" = ${userId}`;
}

/** Rewards a fulfilled commitment, capped at the maximum. */
export async function rewardReputation(tx: Tx, userId: string, points = COMPLETION_BONUS) {
  await tx.$executeRaw`UPDATE "users" SET "reputation" = LEAST(${REPUTATION_MAX}, "reputation" + ${points}) WHERE "id" = ${userId}`;
}

export function reputationTier(score: number) {
  if (score >= 90) return { label: "Excelente", className: "text-emerald-300" };
  if (score >= 70) return { label: "Confiable", className: "text-sky-300" };
  if (score >= 40) return { label: "Regular", className: "text-amber-300" };
  return { label: "En riesgo", className: "text-rose-300" };
}
