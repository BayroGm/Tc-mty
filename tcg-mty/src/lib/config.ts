
export const GAMES = ["MTG", "POKEMON", "YUGIOH", "ONE_PIECE"] as const;
export type GameId = (typeof GAMES)[number];

export const GAME_LABEL: Record<string, string> = {
  MTG: "Magic",
  POKEMON: "Pokémon",
  YUGIOH: "Yu-Gi-Oh!",
  ONE_PIECE: "One Piece",
};

export const GAME_STYLE: Record<string, string> = {
  MTG: "bg-orange-400/15 text-orange-200 ring-orange-300/30",
  POKEMON: "bg-yellow-300/15 text-yellow-200 ring-yellow-300/30",
  YUGIOH: "bg-violet-400/15 text-violet-200 ring-violet-300/30",
  ONE_PIECE: "bg-red-400/15 text-red-200 ring-red-300/30",
};

export const FOIL_LABEL: Record<string, string> = {
  MTG: "Foil",
  POKEMON: "Holo",
  YUGIOH: "Foil",
  ONE_PIECE: "Foil",
};

export const CONDITIONS = ["NM", "LP", "MP", "HP"] as const;
export const FINISHES = ["NORMAL", "FOIL"] as const;
export const LANGUAGES = ["EN", "ES", "JP"] as const;

export const LANGUAGE_LABEL: Record<string, string> = { EN: "Inglés", ES: "Español", JP: "Japonés" };
export const LANGUAGE_FLAG: Record<string, string> = { EN: "🇺🇸 EN", ES: "🇲🇽 ES", JP: "🇯🇵 JP" };

export const CONDITION_LABEL: Record<string, string> = {
  NM: "Near Mint",
  LP: "Lightly Played",
  MP: "Moderately Played",
  HP: "Heavily Played",
};

export const CONDITION_FACTOR: Record<string, number> = { NM: 1, LP: 0.88, MP: 0.72, HP: 0.55 };

/** Higher is better: NM > LP > MP > HP. */
export const CONDITION_RANK: Record<string, number> = { NM: 4, LP: 3, MP: 2, HP: 1 };

export function meetsCondition(actual: string, minimum: string) {
  return (CONDITION_RANK[actual] ?? 0) >= (CONDITION_RANK[minimum] ?? 0);
}

/** Conditions that satisfy a minimum, e.g. LP → [NM, LP]. */
export function conditionsAtLeast(minimum: string): ("NM" | "LP" | "MP" | "HP")[] {
  return CONDITIONS.filter((c) => meetsCondition(c, minimum));
}

export function feeFor(amountCents: number, bps: number) {
  return Math.round((amountCents * bps) / 10000);
}

export function roundMxnCents(cents: number) {
  const pesos = cents / 100;
  const rounded = pesos < 100 ? Math.max(5, Math.round(pesos / 5) * 5) : Math.round(pesos / 10) * 10;
  return rounded * 100;
}

export function usdCentsToMxnCents(usdCents: number, rate: number) {
  return roundMxnCents(usdCents * rate);
}

export function indexedPriceCents(refUsdCents: number, rate: number, indexPct: number) {
  return usdCentsToMxnCents((refUsdCents * indexPct) / 100, rate);
}

export function formatMXN(cents: number) {
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

export function formatUSD(cents: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

export function formatBps(bps: number) {
  return `${(bps / 100).toLocaleString("es-MX", { maximumFractionDigits: 2 })}%`;
}
