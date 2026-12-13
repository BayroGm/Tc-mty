import "server-only";
import { after } from "next/server";
import { db } from "@/lib/db";
import { evaluatePriceWatchesFor } from "@/lib/price-watch";
import { parseCsv } from "@/lib/csv";
import { catalogPrintings, scryfallLookup, type CatalogCandidate } from "@/lib/catalog";
import { getSettings } from "@/lib/settings";
import { referenceUsdCents } from "@/lib/listings";
import { GAMES, indexedPriceCents, type GameId } from "@/lib/config";
import { LedgerError } from "@/lib/ledger";

export const MAX_CSV_BYTES = 1_000_000;
export const MAX_CSV_ROWS = 1000;
const MAX_LOOKUPS = 300;

export const CSV_TEMPLATE = [
  "game,name,set,collector_number,quantity,condition,language,finish,price_mxn,index_pct,notes",
  "MTG,Sol Ring,CMM,410,4,NM,EN,NORMAL,45,,",
  "MTG,Lightning Bolt,2X2,117,8,LP,ES,FOIL,,110,Precio indexado al USD",
  'MTG,"Fable of the Mirror-Breaker // Reflection of Kiki-Jiki",NEO,141,1,NM,JP,NORMAL,180,,Japonés',
].join("\r\n");

const HEADER_ALIASES: Record<string, string[]> = {
  game: ["game", "juego", "tcg"],
  name: ["name", "nombre", "card", "carta", "card name", "card_name"],
  set: ["set", "set_code", "edicion", "edición", "expansion", "expansión", "set code"],
  number: ["collector_number", "number", "numero", "número", "cn", "collector number", "no"],
  quantity: ["quantity", "qty", "cantidad", "count", "stock"],
  condition: ["condition", "condicion", "condición", "estado"],
  language: ["language", "idioma", "lang"],
  finish: ["finish", "acabado", "foil", "holo"],
  price: ["price_mxn", "price", "precio", "precio_mxn", "precio mxn"],
  index: ["index_pct", "indice", "índice", "index"],
  notes: ["notes", "notas", "comentarios"],
};

const CONDITIONS: Record<string, "NM" | "LP" | "MP" | "HP"> = {
  nm: "NM", "near mint": "NM", m: "NM", mint: "NM",
  lp: "LP", sp: "LP", "lightly played": "LP", ex: "LP", excellent: "LP",
  mp: "MP", "moderately played": "MP", played: "MP", gd: "MP",
  hp: "HP", "heavily played": "HP", damaged: "HP", dmg: "HP", poor: "HP",
};
const LANGUAGES: Record<string, "EN" | "ES" | "JP"> = {
  en: "EN", english: "EN", ingles: "EN", inglés: "EN",
  es: "ES", sp: "ES", spanish: "ES", español: "ES", espanol: "ES",
  jp: "JP", ja: "JP", japanese: "JP", japones: "JP", japonés: "JP",
};

function finishOf(raw: string): "NORMAL" | "FOIL" | null {
  const v = raw.trim().toLowerCase();
  if (!v || ["normal", "nonfoil", "non-foil", "no", "false", "0"].includes(v)) return "NORMAL";
  if (["foil", "holo", "etched", "si", "sí", "yes", "true", "1", "reverse holo"].includes(v)) return "FOIL";
  return null;
}

function parseMoney(raw: string) {
  const v = raw.replace(/[$\s,]/g, "");
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
}

export type ImportRowResult = {
  line: number;
  status: "created" | "updated" | "skipped" | "error" | "ok";
  message: string;
  cardName?: string;
  setCode?: string;
  quantity?: number;
  priceCents?: number;
};

type ParsedRow = {
  line: number;
  game: GameId;
  name: string;
  set: string | null;
  number: string | null;
  quantity: number;
  condition: "NM" | "LP" | "MP" | "HP";
  language: "EN" | "ES" | "JP";
  finish: "NORMAL" | "FOIL";
  priceCents: number | null;
  indexPct: number | null;
  notes: string | null;
};

export function parseInventoryCsv(text: string) {
  if (text.length > MAX_CSV_BYTES) throw new LedgerError("El archivo supera 1 MB.");
  const rows = parseCsv(text);
  if (rows.length < 2) throw new LedgerError("El CSV no tiene filas de datos.");
  if (rows.length - 1 > MAX_CSV_ROWS) throw new LedgerError(`Máximo ${MAX_CSV_ROWS} filas por archivo.`);
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col: Record<string, number> = {};
  for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
    const idx = header.findIndex((h) => aliases.includes(h));
    if (idx >= 0) col[key] = idx;
  }
  const missing = ["name", "quantity"].filter((k) => col[k] === undefined);
  if (missing.length) throw new LedgerError(`Faltan columnas obligatorias: ${missing.join(", ")}. Descarga la plantilla para ver el formato.`);
  if (col.price === undefined && col.index === undefined) throw new LedgerError("Incluye la columna price_mxn (o index_pct para precio indexado a USD).");

  const parsed: ParsedRow[] = [];
  const errors: ImportRowResult[] = [];
  rows.slice(1).forEach((cells, i) => {
    const line = i + 2;
    const get = (k: string) => (col[k] === undefined ? "" : (cells[col[k]] ?? "").trim());
    const fail = (message: string) => errors.push({ line, status: "error", message, cardName: get("name") || undefined });
    const name = get("name");
    if (!name) return fail("Falta el nombre de la carta.");
    const gameRaw = (get("game") || "MTG").toUpperCase().replace(/[\s-]/g, "_");
    const game = (gameRaw === "YGO" ? "YUGIOH" : gameRaw === "OP" ? "ONE_PIECE" : gameRaw) as GameId;
    if (!GAMES.includes(game)) return fail(`Juego inválido: ${gameRaw}. Usa MTG, POKEMON, YUGIOH u ONE_PIECE.`);
    const quantity = Number(get("quantity"));
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > 999) return fail("Cantidad inválida (entero de 0 a 999).");
    const condition = CONDITIONS[(get("condition") || "NM").toLowerCase()];
    if (!condition) return fail(`Condición inválida: ${get("condition")}. Usa NM, LP, MP o HP.`);
    const language = LANGUAGES[(get("language") || "EN").toLowerCase()];
    if (!language) return fail(`Idioma inválido: ${get("language")}. Usa EN, ES o JP.`);
    const finish = finishOf(get("finish"));
    if (!finish) return fail(`Acabado inválido: ${get("finish")}. Usa NORMAL o FOIL.`);
    const priceCents = parseMoney(get("price"));
    if (Number.isNaN(priceCents)) return fail(`Precio inválido: ${get("price")}.`);
    const indexRaw = get("index");
    const indexPct = indexRaw ? Number(indexRaw.replace("%", "")) : null;
    if (indexPct !== null && (!Number.isInteger(indexPct) || indexPct < 50 || indexPct > 200)) return fail("index_pct debe ser un entero entre 50 y 200.");
    if (indexPct === null && (priceCents === null || priceCents < 500 || priceCents > 100_000_000)) return fail("Precio requerido entre $5 y $1,000,000 MXN (o usa index_pct).");
    parsed.push({
      line,
      game,
      name: name.slice(0, 141),
      set: get("set").toUpperCase() || null,
      number: get("number") || null,
      quantity,
      condition,
      language,
      finish,
      priceCents: indexPct === null ? priceCents : null,
      indexPct,
      notes: get("notes").slice(0, 240) || null,
    });
  });
  return { parsed, errors };
}

type ResolvedCard = { catalog: CatalogCandidate & { id?: string }; finishes: ("NORMAL" | "FOIL")[] | null };

async function resolveCard(row: ParsedRow): Promise<ResolvedCard | null> {
  const existing = await db.cardCatalog.findFirst({
    where: {
      game: row.game,
      name: { equals: row.name, mode: "insensitive" },
      ...(row.set ? { setCode: { equals: row.set, mode: "insensitive" } } : {}),
      ...(row.number ? { collectorNumber: row.number } : {}),
    },
    orderBy: { updatedAt: "desc" },
  });
  if (existing) {
    return {
      catalog: {
        id: existing.id,
        game: existing.game,
        externalId: existing.externalId,
        name: existing.name,
        setCode: existing.setCode,
        setName: existing.setName,
        collectorNumber: existing.collectorNumber,
        rarity: existing.rarity,
        imageUrl: existing.imageUrl,
        refPriceUsdCents: existing.refPriceUsdCents,
        refPriceFoilUsdCents: existing.refPriceFoilUsdCents,
        finishes: [],
        metadata: existing.metadata as Record<string, string | number | null>,
      },
      finishes: null,
    };
  }
  if (row.game === "MTG") {
    const found = await scryfallLookup({ name: row.name, setCode: row.set, collectorNumber: row.number });
    return found ? { catalog: found, finishes: found.finishes } : null;
  }
  const printings = await catalogPrintings(row.game, row.name);
  const match =
    printings.find((p) => (!row.set || p.setCode.toUpperCase() === row.set) && (!row.number || p.collectorNumber.toUpperCase() === row.number.toUpperCase())) ??
    (row.set || row.number ? null : printings[0]);
  return match ? { catalog: match, finishes: match.finishes } : null;
}

/**
 * Validates and imports a store inventory CSV. In dry-run mode nothing is written; otherwise each row
 * creates or updates the store-owned listing for (card, condition, language, finish).
 */
export async function importStoreInventory(input: { storeId: string; accountUserId: string; text: string; dryRun: boolean }) {
  const settings = await getSettings();
  const { parsed, errors } = parseInventoryCsv(input.text);
  const results: ImportRowResult[] = [...errors];
  const cache = new Map<string, ResolvedCard | null>();
  const watchCandidates: string[] = [];

  for (const row of parsed) {
    const key = `${row.game}|${row.name.toLowerCase()}|${row.set ?? ""}|${row.number ?? ""}`;
    if (!cache.has(key)) {
      if (cache.size >= MAX_LOOKUPS) {
        results.push({ line: row.line, status: "error", message: "Demasiadas cartas distintas en un archivo; divídelo en partes.", cardName: row.name });
        continue;
      }
      try {
        cache.set(key, await resolveCard(row));
      } catch {
        results.push({ line: row.line, status: "error", message: "El proveedor del catálogo no respondió; reintenta.", cardName: row.name });
        continue;
      }
    }
    const resolved = cache.get(key);
    if (!resolved) {
      results.push({ line: row.line, status: "error", message: `No encontramos "${row.name}"${row.set ? ` en ${row.set}` : ""}${row.number ? ` #${row.number}` : ""} en el catálogo.`, cardName: row.name });
      continue;
    }
    const card = resolved.catalog;
    if (resolved.finishes && resolved.finishes.length && !resolved.finishes.includes(row.finish)) {
      results.push({ line: row.line, status: "error", message: `${card.name} (${card.setCode}) no existe en acabado ${row.finish}.`, cardName: card.name, setCode: card.setCode });
      continue;
    }
    let priceCents = row.priceCents;
    if (row.indexPct !== null) {
      const ref = referenceUsdCents(card, row.finish);
      if (!ref) {
        results.push({ line: row.line, status: "error", message: `${card.name} no tiene precio USD de referencia; usa price_mxn.`, cardName: card.name, setCode: card.setCode });
        continue;
      }
      priceCents = indexedPriceCents(ref, settings.usdToMxnRate, row.indexPct);
    }

    if (input.dryRun) {
      results.push({ line: row.line, status: "ok", message: row.quantity === 0 ? "Se marcará como agotada" : "Lista para importar", cardName: card.name, setCode: card.setCode, quantity: row.quantity, priceCents: priceCents ?? undefined });
      continue;
    }

    const { finishes: _f, id: knownId, ...catalogData } = card;
    void _f;
    const catalogId =
      knownId ??
      (
        await db.cardCatalog.upsert({
          where: { game_externalId: { game: catalogData.game, externalId: catalogData.externalId } },
          create: catalogData,
          update: { refPriceUsdCents: catalogData.refPriceUsdCents, refPriceFoilUsdCents: catalogData.refPriceFoilUsdCents, imageUrl: catalogData.imageUrl },
        })
      ).id;

    const existing = await db.listing.findFirst({
      where: { sellerId: input.accountUserId, officialStoreId: input.storeId, catalogId, condition: row.condition, language: row.language, finish: row.finish },
    });
    const data = {
      quantity: row.quantity,
      priceCents: priceCents!,
      pricingMode: row.indexPct !== null ? ("INDEXED_USD" as const) : ("FIXED_MXN" as const),
      indexPct: row.indexPct ?? 100,
      notes: row.notes,
      status: row.quantity > 0 ? ("ACTIVE" as const) : ("PAUSED" as const),
    };
    if (existing) {
      await db.listing.update({ where: { id: existing.id }, data });
      if (data.status === "ACTIVE" && (data.priceCents < existing.priceCents || existing.status !== "ACTIVE")) watchCandidates.push(existing.id);
      results.push({ line: row.line, status: "updated", message: row.quantity === 0 ? "Marcada como agotada" : "Actualizada", cardName: card.name, setCode: card.setCode, quantity: row.quantity, priceCents: data.priceCents });
    } else if (row.quantity === 0) {
      results.push({ line: row.line, status: "skipped", message: "Cantidad 0: no se creó la publicación", cardName: card.name, setCode: card.setCode });
    } else {
      const created = await db.listing.create({
        data: {
          ...data,
          sellerId: input.accountUserId,
          officialStoreId: input.storeId,
          preferredStoreId: input.storeId,
          catalogId,
          condition: row.condition,
          language: row.language,
          finish: row.finish,
        },
      });
      watchCandidates.push(created.id);
      results.push({ line: row.line, status: "created", message: "Creada", cardName: card.name, setCode: card.setCode, quantity: row.quantity, priceCents: data.priceCents });
    }
  }

  if (watchCandidates.length) {
    after(async () => {
      await evaluatePriceWatchesFor(watchCandidates);
    });
  }

  results.sort((a, b) => a.line - b.line);
  const count = (s: ImportRowResult["status"]) => results.filter((r) => r.status === s).length;
  return {
    dryRun: input.dryRun,
    summary: { rows: results.length, ok: count("ok"), created: count("created"), updated: count("updated"), skipped: count("skipped"), errors: count("error") },
    results,
  };
}
