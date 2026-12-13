import "server-only";
import { db } from "@/lib/db";
import { LedgerError } from "@/lib/ledger";
import { catalogPrintings } from "@/lib/catalog";
import { GAMES, type GameId } from "@/lib/config";

/**
 * Verifies a printing against the live catalog provider and upserts it into the local catalog.
 * Used by every flow where the client picks a printing (publishing, bounties, price alerts).
 */
export async function resolveCatalogPrinting(input: { game: string; name: string; externalId: string }) {
  if (!GAMES.includes(input.game as GameId)) throw new LedgerError("Juego inválido.");
  const name = input.name.trim();
  if (!name || !input.externalId) throw new LedgerError("Selecciona una carta del catálogo.");

  const known = await db.cardCatalog.findUnique({ where: { game_externalId: { game: input.game as GameId, externalId: input.externalId } } });

  let candidates;
  try {
    candidates = await catalogPrintings(input.game as GameId, name);
  } catch {
    if (known) return { catalog: known, finishes: null as ("NORMAL" | "FOIL")[] | null };
    throw new LedgerError("No se pudo verificar la carta con el proveedor del catálogo. Intenta de nuevo.");
  }
  const candidate = candidates.find((c) => c.externalId === input.externalId);
  if (!candidate) {
    if (known) return { catalog: known, finishes: null };
    throw new LedgerError("No encontramos esa impresión en el catálogo.");
  }

  const { finishes, ...catalogData } = candidate;
  const catalog = await db.cardCatalog.upsert({
    where: { game_externalId: { game: candidate.game, externalId: candidate.externalId } },
    create: catalogData,
    update: {
      name: candidate.name,
      setCode: candidate.setCode,
      setName: candidate.setName,
      collectorNumber: candidate.collectorNumber,
      rarity: candidate.rarity,
      imageUrl: candidate.imageUrl,
      refPriceUsdCents: candidate.refPriceUsdCents,
      refPriceFoilUsdCents: candidate.refPriceFoilUsdCents,
      metadata: candidate.metadata,
    },
  });
  return { catalog, finishes };
}
