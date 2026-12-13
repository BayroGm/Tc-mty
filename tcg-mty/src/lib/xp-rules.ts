export type XpEventName =
  | "ORDER_COMPLETED"
  | "SALE_COMPLETED"
  | "ON_TIME_DEPOSIT"
  | "TRADE_COMPLETED"
  | "BOUNTY_HUNTED"
  | "BOUNTY_FULFILLED"
  | "LOOT_PICKUP"
  | "ADMIN_ADJUSTMENT";

export type BadgeName = "LOOT_HUNTER" | "VERIFIED_TRADER" | "BOUNTY_SLAYER" | "MTY_LEGEND";

/** Points granted per event. ADMIN_ADJUSTMENT always carries an explicit amount. */
export const XP_POINTS: Record<Exclude<XpEventName, "ADMIN_ADJUSTMENT">, number> = {
  ORDER_COMPLETED: 20,
  SALE_COMPLETED: 30,
  ON_TIME_DEPOSIT: 15,
  TRADE_COMPLETED: 40,
  BOUNTY_HUNTED: 50,
  BOUNTY_FULFILLED: 15,
  LOOT_PICKUP: 25,
};

/** Events that count as a completed deal for the public trust metrics. */
export const DEAL_EVENTS: ReadonlySet<XpEventName> = new Set(["ORDER_COMPLETED", "SALE_COMPLETED", "TRADE_COMPLETED", "BOUNTY_HUNTED", "BOUNTY_FULFILLED"]);

export const XP_EVENT_LABELS: Record<XpEventName, string> = {
  ORDER_COMPLETED: "Compra completada",
  SALE_COMPLETED: "Venta completada",
  ON_TIME_DEPOSIT: "Depósito puntual en tienda",
  TRADE_COMPLETED: "Intercambio exitoso",
  BOUNTY_HUNTED: "Bounty cazado",
  BOUNTY_FULFILLED: "Bounty recibido",
  LOOT_PICKUP: "Loot recogido",
  ADMIN_ADJUSTMENT: "Ajuste de administración",
};

export const MAX_LEVEL = 50;
/** Level from which Hora de Loot opens early even without the LOOT_HUNTER badge. */
export const LOOT_EARLY_ACCESS_LEVEL = 5;

export const BADGE_RULES = {
  LOOT_HUNTER_PICKUPS: 3,
  VERIFIED_TRADER_DEALS: 10,
  VERIFIED_TRADER_REPUTATION: 90,
  BOUNTY_SLAYER_HUNTS: 3,
  MTY_LEGEND_LEVEL: 10,
} as const;

export const BADGES: Record<BadgeName, { label: string; emoji: string; description: string; perk: string; tone: string }> = {
  LOOT_HUNTER: {
    label: "Loot Hunter",
    emoji: "⚡",
    description: `Recogiste ${BADGE_RULES.LOOT_HUNTER_PICKUPS} cartas de Hora de Loot.`,
    perk: "Acceso anticipado a cada drop de Hora de Loot.",
    tone: "border-amber-400/40 bg-amber-400/10 text-amber-200",
  },
  VERIFIED_TRADER: {
    label: "Verified Trader",
    emoji: "🛡️",
    description: `${BADGE_RULES.VERIFIED_TRADER_DEALS} tratos completados con reputación de ${BADGE_RULES.VERIFIED_TRADER_REPUTATION}+.`,
    perk: "Sello de confianza visible en tu carpeta pública y en tus propuestas.",
    tone: "border-emerald-400/40 bg-emerald-400/10 text-emerald-200",
  },
  BOUNTY_SLAYER: {
    label: "Bounty Slayer",
    emoji: "🎯",
    description: `Cazaste ${BADGE_RULES.BOUNTY_SLAYER_HUNTS} bounties de Se Busca.`,
    perk: "Destacado como cazador en tu carpeta pública.",
    tone: "border-rose-400/40 bg-rose-400/10 text-rose-200",
  },
  MTY_LEGEND: {
    label: "MTY Legend",
    emoji: "👑",
    description: `Alcanzaste el nivel ${BADGE_RULES.MTY_LEGEND_LEVEL}.`,
    perk: "Acceso anticipado a Hora de Loot y marco dorado en tu perfil.",
    tone: "border-violet-400/40 bg-violet-400/10 text-violet-200",
  },
};

export const BADGE_ORDER: BadgeName[] = ["MTY_LEGEND", "VERIFIED_TRADER", "BOUNTY_SLAYER", "LOOT_HUNTER"];

/** Cumulative XP needed to reach a level: 0, 100, 300, 600, 1000, 1500… (50·L·(L−1)). */
export function xpForLevel(level: number) {
  const l = Math.max(1, Math.min(MAX_LEVEL, Math.floor(level)));
  return 50 * l * (l - 1);
}

export function levelForXp(xp: number) {
  let level = 1;
  while (level < MAX_LEVEL && xp >= xpForLevel(level + 1)) level++;
  return level;
}

export function levelProgress(xp: number) {
  const level = levelForXp(xp);
  const floor = xpForLevel(level);
  const next = level >= MAX_LEVEL ? null : xpForLevel(level + 1);
  const span = next === null ? 1 : next - floor;
  const into = xp - floor;
  return { level, xp, floor, next, into, toNext: next === null ? 0 : next - xp, pct: next === null ? 100 : Math.min(100, Math.round((into / span) * 100)) };
}

export function levelTitle(level: number) {
  if (level >= 20) return "Leyenda regia";
  if (level >= 10) return "Leyenda de MTY";
  if (level >= 7) return "Veterano";
  if (level >= 5) return "Cazador VIP";
  if (level >= 3) return "Duelista";
  return "Novato";
}

/** Hora de Loot early access: LOOT_HUNTER or MTY_LEGEND badge, or level ≥ LOOT_EARLY_ACCESS_LEVEL. */
export function hasLootEarlyAccess(user: { level: number; badges: readonly BadgeName[] }) {
  return user.level >= LOOT_EARLY_ACCESS_LEVEL || user.badges.includes("LOOT_HUNTER") || user.badges.includes("MTY_LEGEND");
}
