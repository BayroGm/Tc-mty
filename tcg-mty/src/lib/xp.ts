import "server-only";
import { db } from "@/lib/db";
import { notifications, type NotificationInput } from "@/lib/notifications";
import type { BadgeType, XpEvent } from "@/generated/prisma/client";
import {
  BADGE_RULES,
  BADGES,
  DEAL_EVENTS,
  XP_POINTS,
  hasLootEarlyAccess,
  levelForXp,
  levelTitle,
  type BadgeName,
} from "@/lib/xp-rules";

export type AwardXpInput = {
  userId: string;
  event: XpEvent;
  orderId?: string | null;
  tradeId?: string | null;
  bountyId?: string | null;
  /** Overrides the default idempotency key `${event}:${orderId|tradeId|bountyId}`. */
  sourceKey?: string;
  /** Required for ADMIN_ADJUSTMENT; otherwise the rule table decides. */
  points?: number;
  note?: string;
};

export type AwardXpResult = {
  awarded: boolean;
  points: number;
  xp: number;
  level: number;
  leveledUp: boolean;
  newBadges: BadgeType[];
};

function resolveSourceKey(input: AwardXpInput) {
  if (input.sourceKey) return input.sourceKey;
  const ref = input.orderId ?? input.tradeId ?? input.bountyId;
  if (!ref) throw new Error(`awardUserXp(${input.event}) necesita orderId, tradeId, bountyId o sourceKey.`);
  return `${input.event}:${ref}`;
}

function resolvePoints(input: AwardXpInput) {
  if (input.event === "ADMIN_ADJUSTMENT") {
    if (!Number.isInteger(input.points) || input.points === 0) throw new Error("ADMIN_ADJUSTMENT requiere un número entero de puntos distinto de cero.");
    return input.points!;
  }
  return input.points ?? XP_POINTS[input.event];
}

/**
 * Grants XP once per (user, sourceKey), recomputes the level, bumps the completed-deals counter and
 * evaluates badges, all in one transaction serialized by a row lock on the user.
 */
export async function awardUserXp(input: AwardXpInput): Promise<AwardXpResult> {
  const sourceKey = resolveSourceKey(input);
  const points = resolvePoints(input);
  const isDeal = DEAL_EVENTS.has(input.event);

  const result = await db.$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<{ xp: number; level: number; completed_deals_count: number; reputation: number }[]>`
      SELECT "xp", "level", "completed_deals_count", "reputation" FROM "users" WHERE "id" = ${input.userId} FOR UPDATE`;
    if (!row) throw new Error("Usuario no encontrado para XP.");

    const already = await tx.userXpLog.findUnique({ where: { userId_sourceKey: { userId: input.userId, sourceKey } }, select: { id: true } });
    if (already) return { awarded: false, points: 0, xp: row.xp, level: row.level, leveledUp: false, newBadges: [] as BadgeType[] };

    const xp = Math.max(0, row.xp + points);
    const level = levelForXp(xp);
    const deals = row.completed_deals_count + (isDeal ? 1 : 0);
    await tx.user.update({ where: { id: input.userId }, data: { xp, level, completedDealsCount: deals } });
    await tx.userXpLog.create({
      data: {
        userId: input.userId,
        event: input.event,
        points,
        sourceKey,
        orderId: input.orderId ?? null,
        tradeId: input.tradeId ?? null,
        bountyId: input.bountyId ?? null,
        note: input.note?.slice(0, 200) ?? null,
        xpAfter: xp,
        levelBefore: row.level,
        levelAfter: level,
        celebratedAt: level > row.level ? null : new Date(),
      },
    });

    const owned = new Set((await tx.userBadge.findMany({ where: { userId: input.userId }, select: { badge: true } })).map((b) => b.badge));
    const earned: BadgeType[] = [];
    const consider = async (badge: BadgeType, check: () => Promise<boolean> | boolean) => {
      if (!owned.has(badge) && (await check())) earned.push(badge);
    };
    await consider("LOOT_HUNTER", async () => (await tx.userXpLog.count({ where: { userId: input.userId, event: "LOOT_PICKUP" } })) >= BADGE_RULES.LOOT_HUNTER_PICKUPS);
    await consider("BOUNTY_SLAYER", async () => (await tx.userXpLog.count({ where: { userId: input.userId, event: "BOUNTY_HUNTED" } })) >= BADGE_RULES.BOUNTY_SLAYER_HUNTS);
    await consider("VERIFIED_TRADER", () => deals >= BADGE_RULES.VERIFIED_TRADER_DEALS && row.reputation >= BADGE_RULES.VERIFIED_TRADER_REPUTATION);
    await consider("MTY_LEGEND", () => level >= BADGE_RULES.MTY_LEGEND_LEVEL);
    if (earned.length) await tx.userBadge.createMany({ data: earned.map((badge) => ({ userId: input.userId, badge })), skipDuplicates: true });

    return { awarded: true, points, xp, level, leveledUp: level > row.level, newBadges: earned };
  });

  if (result.awarded && (result.leveledUp || result.newBadges.length)) {
    const outbox: NotificationInput[] = [];
    if (result.leveledUp) {
      outbox.push({
        userId: input.userId,
        event: "LEVEL_UP",
        title: `¡Subiste a nivel ${result.level}!`,
        body: `Ahora eres ${levelTitle(result.level)} con ${result.xp.toLocaleString("es-MX")} XP.${result.level === 5 ? " Desbloqueaste el acceso anticipado a Hora de Loot." : ""}`,
        href: "/perfil#nivel",
        data: { level: result.level, xp: result.xp },
      });
    }
    for (const badge of result.newBadges) {
      const meta = BADGES[badge as BadgeName];
      outbox.push({
        userId: input.userId,
        event: "BADGE_UNLOCKED",
        title: `${meta.emoji} Insignia desbloqueada: ${meta.label}`,
        body: `${meta.description} Beneficio: ${meta.perk}`,
        href: "/perfil#insignias",
        data: { badge },
      });
    }
    await notifications.notify(outbox);
  }
  return result;
}

/**
 * Post-commit hook for business flows: XP must never roll back or block a sale, trade or bounty,
 * so failures are logged and swallowed. Grants run sequentially (one DB connection is enough).
 */
export async function grantXp(inputs: AwardXpInput[]) {
  const results: AwardXpResult[] = [];
  for (const input of inputs) {
    try {
      results.push(await awardUserXp(input));
    } catch (error) {
      console.error(`[xp] ${input.event} para ${input.userId} falló:`, error instanceof Error ? error.message : error);
    }
  }
  return results;
}

/** Re-checks reputation-gated badges (VERIFIED_TRADER) after reputation changes without new XP. */
export async function refreshBadges(userId: string) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { completedDealsCount: true, reputation: true, level: true } });
  if (!user) return [];
  const earned: BadgeType[] = [];
  if (user.completedDealsCount >= BADGE_RULES.VERIFIED_TRADER_DEALS && user.reputation >= BADGE_RULES.VERIFIED_TRADER_REPUTATION) earned.push("VERIFIED_TRADER");
  if (user.level >= BADGE_RULES.MTY_LEGEND_LEVEL) earned.push("MTY_LEGEND");
  if (!earned.length) return [];
  const created = await db.userBadge.createMany({ data: earned.map((badge) => ({ userId, badge })), skipDuplicates: true });
  return created.count ? earned : [];
}

export async function badgesFor(userId: string) {
  return db.userBadge.findMany({ where: { userId }, orderBy: { awardedAt: "asc" } });
}

/** Whether the user may claim Hora de Loot items before startsAt. */
export async function lootEarlyAccessFor(userId: string | null) {
  if (!userId) return false;
  const user = await db.user.findUnique({ where: { id: userId }, select: { level: true, badges: { select: { badge: true } } } });
  if (!user) return false;
  return hasLootEarlyAccess({ level: user.level, badges: user.badges.map((b) => b.badge as BadgeName) });
}

/** Level-ups and badges the client has not celebrated yet (oldest first, capped). */
export async function pendingCelebrations(userId: string) {
  const [levels, badges] = await Promise.all([
    db.userXpLog.findMany({ where: { userId, celebratedAt: null }, orderBy: { createdAt: "asc" }, take: 5, select: { id: true, levelAfter: true, xpAfter: true } }),
    db.userBadge.findMany({ where: { userId, celebratedAt: null }, orderBy: { awardedAt: "asc" }, take: 5, select: { id: true, badge: true } }),
  ]);
  return {
    levels: levels.map((l) => ({ id: l.id, level: l.levelAfter, xp: l.xpAfter, title: levelTitle(l.levelAfter) })),
    badges: badges.map((b) => ({ id: b.id, badge: b.badge as BadgeName })),
  };
}

export async function markCelebrated(userId: string, ids: { levels: string[]; badges: string[] }) {
  const now = new Date();
  await db.$transaction([
    db.userXpLog.updateMany({ where: { userId, id: { in: ids.levels.slice(0, 20) }, celebratedAt: null }, data: { celebratedAt: now } }),
    db.userBadge.updateMany({ where: { userId, id: { in: ids.badges.slice(0, 20) }, celebratedAt: null }, data: { celebratedAt: now } }),
  ]);
}

export async function recentXp(userId: string, take = 8) {
  return db.userXpLog.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take });
}
