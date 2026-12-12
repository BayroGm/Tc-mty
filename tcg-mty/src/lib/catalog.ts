import "server-only";
import { cacheLife } from "next/cache";
import type { GameId } from "@/lib/config";

export type CatalogCandidate = {
  game: GameId;
  externalId: string;
  name: string;
  setCode: string;
  setName: string;
  collectorNumber: string;
  rarity: string;
  imageUrl: string;
  refPriceUsdCents: number | null;
  refPriceFoilUsdCents: number | null;
  finishes: ("NORMAL" | "FOIL")[];
  metadata: Record<string, string | number | null>;
};

const UA = { "User-Agent": "TCG-MTY-Prototype/0.1", Accept: "application/json" };

async function getJson<T>(url: string, headers: Record<string, string> = {}, attempts = 3): Promise<T | null> {
  let lastError: Error = new Error("Proveedor sin respuesta");
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await fetch(url, { headers: { ...UA, ...headers }, signal: AbortSignal.timeout(12000) });
      if (res.status === 404 || res.status === 400) return null;
      if (res.ok) return (await res.json()) as T;
      lastError = new Error(`Proveedor respondió HTTP ${res.status}`);
      if (res.status < 500 && res.status !== 429) break;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error("Error de red");
    }
    if (attempt < attempts) await new Promise((r) => setTimeout(r, 350 * attempt));
  }
  throw lastError;
}

const usdToCents = (v: string | number | null | undefined) => {
  const n = typeof v === "string" ? Number(v) : v;
  return n && n > 0 ? Math.round(n * 100) : null;
};

const clean = (q: string) => q.replace(/["*\\]/g, "").trim();

/* ---------------- Magic: The Gathering · Scryfall ---------------- */

type ScryfallCard = {
  id: string;
  name: string;
  set: string;
  set_name: string;
  collector_number: string;
  rarity: string;
  type_line?: string;
  mana_cost?: string;
  artist?: string;
  finishes?: string[];
  image_uris?: { normal: string };
  card_faces?: { image_uris?: { normal: string }; mana_cost?: string }[];
  prices: { usd: string | null; usd_foil: string | null; usd_etched: string | null };
};

function scryfallToCandidate(c: ScryfallCard): CatalogCandidate | null {
  const image = c.image_uris?.normal ?? c.card_faces?.[0]?.image_uris?.normal;
  if (!image) return null;
  const fin = c.finishes ?? ["nonfoil"];
  const finishes: ("NORMAL" | "FOIL")[] = [];
  if (fin.includes("nonfoil")) finishes.push("NORMAL");
  if (fin.includes("foil") || fin.includes("etched")) finishes.push("FOIL");
  return {
    game: "MTG",
    externalId: c.id,
    name: c.name,
    setCode: c.set.toUpperCase(),
    setName: c.set_name,
    collectorNumber: c.collector_number,
    rarity: c.rarity,
    imageUrl: image,
    refPriceUsdCents: usdToCents(c.prices.usd),
    refPriceFoilUsdCents: usdToCents(c.prices.usd_foil ?? c.prices.usd_etched),
    finishes: finishes.length ? finishes : ["NORMAL"],
    metadata: { typeLine: c.type_line ?? null, manaCost: c.mana_cost ?? c.card_faces?.[0]?.mana_cost ?? null, artist: c.artist ?? null },
  };
}

const mtg = {
  async autocomplete(q: string) {
    const data = await getJson<{ data: string[] }>(`https://api.scryfall.com/cards/autocomplete?q=${encodeURIComponent(q)}`);
    return data?.data ?? [];
  },
  async printings(name: string): Promise<CatalogCandidate[]> {
    const query = `!"${clean(name)}" game:paper`;
    const data = await getJson<{ data: ScryfallCard[] }>(
      `https://api.scryfall.com/cards/search?q=${encodeURIComponent(query)}&unique=prints&order=released&dir=desc`,
    );
    return (data?.data ?? []).flatMap((c) => {
      const candidate = scryfallToCandidate(c);
      return candidate ? [candidate] : [];
    });
  },
};

/* ---------------- Pokémon TCG · pokemontcg.io ---------------- */

type PokemonCard = {
  id: string;
  name: string;
  number: string;
  rarity?: string;
  hp?: string;
  types?: string[];
  supertype?: string;
  subtypes?: string[];
  set: { id: string; name: string; ptcgoCode?: string };
  images: { small: string; large: string };
  tcgplayer?: { prices?: Record<string, { market?: number | null; mid?: number | null }> };
};

const POKEMON_ATTEMPTS = 5;

const pokemonHeaders = (): Record<string, string> => (process.env.POKEMONTCG_API_KEY ? { "X-Api-Key": process.env.POKEMONTCG_API_KEY } : {});

const pokemon = {
  async autocomplete(q: string) {
    const query = `name:"${clean(q).toLowerCase()}*"`;
    const data = await getJson<{ data: { name: string }[] }>(
      `https://api.pokemontcg.io/v2/cards?q=${encodeURIComponent(query)}&select=name&pageSize=60&orderBy=-set.releaseDate`,
      pokemonHeaders(),
      POKEMON_ATTEMPTS,
    );
    return [...new Set((data?.data ?? []).map((c) => c.name))].slice(0, 8);
  },
  async printings(name: string): Promise<CatalogCandidate[]> {
    const query = `name:"${clean(name).toLowerCase()}*"`;
    const data = await getJson<{ data: PokemonCard[] }>(
      `https://api.pokemontcg.io/v2/cards?q=${encodeURIComponent(query)}&orderBy=-set.releaseDate&pageSize=150`,
      pokemonHeaders(),
      POKEMON_ATTEMPTS,
    );
    const target = name.trim().toLowerCase();
    const exact = (data?.data ?? []).filter((c) => c.name.toLowerCase() === target).slice(0, 40);
    return exact.map((c) => {
      const prices = c.tcgplayer?.prices ?? {};
      const pick = (keys: string[]) => {
        for (const k of keys) {
          const p = prices[k];
          const v = p?.market ?? p?.mid;
          if (v) return usdToCents(v);
        }
        return null;
      };
      const normal = pick(["normal"]);
      const foil = pick(["holofoil", "reverseHolofoil", "1stEditionHolofoil", "unlimitedHolofoil", "1stEdition", "unlimited"]);
      const finishes: ("NORMAL" | "FOIL")[] = [];
      if (normal !== null || Object.keys(prices).length === 0) finishes.push("NORMAL");
      if (foil !== null || Object.keys(prices).length === 0) finishes.push("FOIL");
      return {
        game: "POKEMON" as const,
        externalId: c.id,
        name: c.name,
        setCode: (c.set.ptcgoCode ?? c.set.id).toUpperCase(),
        setName: c.set.name,
        collectorNumber: c.number,
        rarity: c.rarity ?? "Promo",
        imageUrl: c.images.large,
        refPriceUsdCents: normal,
        refPriceFoilUsdCents: foil,
        finishes,
        metadata: { supertype: c.supertype ?? null, subtypes: c.subtypes?.join(", ") ?? null, hp: c.hp ?? null, types: c.types?.join(", ") ?? null },
      };
    });
  },
};

/* ---------------- Yu-Gi-Oh! · YGOPRODeck ---------------- */

type YgoCard = {
  id: number;
  name: string;
  type: string;
  race?: string;
  attribute?: string;
  atk?: number;
  def?: number;
  level?: number;
  card_sets?: { set_name: string; set_code: string; set_rarity: string; set_rarity_code: string; set_price: string }[];
  card_images: { image_url: string }[];
  card_prices: { tcgplayer_price: string }[];
};

const NON_FOIL_YGO = new Set(["Common", "Short Print", "Super Short Print"]);

const yugioh = {
  async autocomplete(q: string) {
    const data = await getJson<{ data: YgoCard[] }>(`https://db.ygoprodeck.com/api/v7/cardinfo.php?fname=${encodeURIComponent(clean(q))}&num=8&offset=0`);
    return (data?.data ?? []).map((c) => c.name);
  },
  async printings(name: string): Promise<CatalogCandidate[]> {
    const data = await getJson<{ data: YgoCard[] }>(`https://db.ygoprodeck.com/api/v7/cardinfo.php?name=${encodeURIComponent(name)}`);
    const card = data?.data?.[0];
    if (!card) return [];
    const metadata = {
      cardType: card.type,
      attribute: card.attribute ?? null,
      race: card.race ?? null,
      level: card.level ?? null,
      atk: card.atk ?? null,
      def: card.def ?? null,
    };
    const fallback = usdToCents(card.card_prices[0]?.tcgplayer_price);
    const sets = card.card_sets ?? [];
    if (sets.length === 0) {
      return [
        {
          game: "YUGIOH" as const,
          externalId: String(card.id),
          name: card.name,
          setCode: "—",
          setName: "Sin set",
          collectorNumber: String(card.id),
          rarity: "—",
          imageUrl: card.card_images[0].image_url,
          refPriceUsdCents: fallback,
          refPriceFoilUsdCents: null,
          finishes: ["NORMAL"],
          metadata,
        },
      ];
    }
    const seen = new Set<string>();
    return sets.flatMap((s) => {
      const externalId = `${card.id}:${s.set_code}:${s.set_rarity_code || s.set_rarity}`;
      if (seen.has(externalId)) return [];
      seen.add(externalId);
      const foil = !NON_FOIL_YGO.has(s.set_rarity);
      const price = usdToCents(s.set_price) ?? fallback;
      return [
        {
          game: "YUGIOH" as const,
          externalId,
          name: card.name,
          setCode: s.set_code.split("-")[0],
          setName: s.set_name,
          collectorNumber: s.set_code,
          rarity: s.set_rarity,
          imageUrl: card.card_images[0].image_url,
          refPriceUsdCents: foil ? null : price,
          refPriceFoilUsdCents: foil ? price : null,
          finishes: [foil ? ("FOIL" as const) : ("NORMAL" as const)],
          metadata,
        },
      ];
    });
  },
};

/* ---------------- One Piece Card Game · optcgapi ---------------- */

type OpCard = {
  card_name: string;
  set_name: string;
  set_id: string;
  card_set_id: string;
  card_image_id: string;
  card_image: string;
  rarity: string;
  market_price: number | null;
  card_color: string | null;
  card_type: string | null;
  card_cost: string | null;
  card_power: string | null;
  counter_amount: number | null;
  attribute: string | null;
  sub_types: string | null;
};

const FOIL_OP = new Set(["SR", "SEC", "L", "SP", "TR", "P"]);

const onePiece = {
  async autocomplete(q: string) {
    const data = await getJson<OpCard[]>(`https://optcgapi.com/api/sets/filtered/?card_name=${encodeURIComponent(clean(q))}`);
    return [...new Set((data ?? []).map((c) => c.card_name))].slice(0, 8);
  },
  async printings(name: string): Promise<CatalogCandidate[]> {
    const data = await getJson<OpCard[]>(`https://optcgapi.com/api/sets/filtered/?card_name=${encodeURIComponent(clean(name))}`);
    return (data ?? [])
      .filter((c) => c.card_name === name)
      .map((c) => {
        const foil = FOIL_OP.has(c.rarity) || /parallel/i.test(c.card_name);
        const price = usdToCents(c.market_price);
        return {
          game: "ONE_PIECE" as const,
          externalId: c.card_image_id,
          name: c.card_name,
          setCode: c.set_id,
          setName: c.set_name,
          collectorNumber: c.card_set_id,
          rarity: c.rarity,
          imageUrl: c.card_image,
          refPriceUsdCents: foil ? null : price,
          refPriceFoilUsdCents: foil ? price : null,
          finishes: [foil ? ("FOIL" as const) : ("NORMAL" as const)],
          metadata: {
            color: c.card_color,
            cardType: c.card_type,
            cost: c.card_cost,
            power: c.card_power,
            counter: c.counter_amount,
            attribute: c.attribute,
            subTypes: c.sub_types,
          },
        };
      });
  },
};

const PROVIDERS = { MTG: mtg, POKEMON: pokemon, YUGIOH: yugioh, ONE_PIECE: onePiece } as const;

export async function catalogAutocomplete(game: GameId, q: string): Promise<string[]> {
  "use cache";
  cacheLife("hours");
  if (clean(q).length < 2) return [];
  return PROVIDERS[game].autocomplete(q);
}

export async function catalogPrintings(game: GameId, name: string): Promise<CatalogCandidate[]> {
  "use cache";
  cacheLife("hours");
  if (!name.trim()) return [];
  return PROVIDERS[game].printings(name);
}

/**
 * Exact Magic printing lookup for bulk imports: set + collector number when available, otherwise name + set,
 * otherwise Scryfall's default printing for the exact name.
 */
export async function scryfallLookup(input: { name: string; setCode?: string | null; collectorNumber?: string | null }): Promise<CatalogCandidate | null> {
  "use cache";
  cacheLife("hours");
  const set = input.setCode?.trim().toLowerCase();
  const number = input.collectorNumber?.trim();
  if (set && number) {
    const exact = await getJson<ScryfallCard>(`https://api.scryfall.com/cards/${encodeURIComponent(set)}/${encodeURIComponent(number)}`);
    if (exact) return scryfallToCandidate(exact);
  }
  const name = input.name.trim();
  if (!name) return null;
  const named = await getJson<ScryfallCard>(`https://api.scryfall.com/cards/named?exact=${encodeURIComponent(name)}${set ? `&set=${encodeURIComponent(set)}` : ""}`);
  return named ? scryfallToCandidate(named) : null;
}

export const METADATA_LABEL: Record<string, string> = {
  typeLine: "Tipo",
  manaCost: "Coste de maná",
  artist: "Artista",
  supertype: "Supertipo",
  subtypes: "Subtipos",
  hp: "HP",
  types: "Tipos",
  cardType: "Tipo de carta",
  attribute: "Atributo",
  race: "Tipo / Raza",
  level: "Nivel / Rango",
  atk: "ATK",
  def: "DEF",
  color: "Color",
  cost: "Coste",
  power: "Poder",
  counter: "Counter",
  subTypes: "Tipos",
};
