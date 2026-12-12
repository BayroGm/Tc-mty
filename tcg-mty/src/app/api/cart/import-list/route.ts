import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { AuthorizationError, authorizeApi } from "@/lib/session";
import { unlockedListingWhere } from "@/lib/listings";
import { GAMES, type GameId } from "@/lib/config";
import { normalizeName, parseDecklist, planFewestStores, planLowestCost, type Offer } from "@/lib/decklist";

export async function POST(request: NextRequest) {
  let user;
  try {
    user = await authorizeApi();
  } catch (error) {
    if (error instanceof AuthorizationError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }

  const body = (await request.json().catch(() => null)) as { text?: unknown; game?: unknown } | null;
  const text = typeof body?.text === "string" ? body.text : "";
  if (!text.trim()) return NextResponse.json({ error: "Pega tu lista de cartas." }, { status: 400 });
  if (text.length > 20000) return NextResponse.json({ error: "La lista es demasiado larga (máx. 20,000 caracteres)." }, { status: 413 });
  const game = typeof body?.game === "string" && GAMES.includes(body.game as GameId) ? (body.game as GameId) : null;

  const { lines, ignored } = parseDecklist(text);
  if (lines.length === 0) return NextResponse.json({ error: "No reconocimos ninguna carta en la lista." }, { status: 422 });

  const names = [...new Set(lines.map((l) => l.name))];
  const listings = await db.listing.findMany({
    where: {
      status: "ACTIVE",
      quantity: { gt: 0 },
      sellerId: { not: user.id },
      seller: { suspendedAt: null },
      preferredStore: { active: true },
      catalog: { name: { in: names, mode: "insensitive" }, ...(game ? { game } : {}) },
      ...unlockedListingWhere(new Date()),
    },
    include: { catalog: true, preferredStore: true, seller: { select: { name: true, handle: true } } },
    take: 2000,
  });

  const byName = new Map<string, Offer[]>();
  for (const l of listings) {
    const key = normalizeName(l.catalog.name);
    const list = byName.get(key) ?? [];
    list.push({
      listingId: l.id,
      storeId: l.preferredStoreId,
      storeName: l.preferredStore.name,
      storeZone: l.preferredStore.zone,
      sellerName: l.seller.handle ?? l.seller.name ?? "vendedor",
      cardName: l.catalog.name,
      setCode: l.catalog.setCode,
      setName: l.catalog.setName,
      imageUrl: l.catalog.imageUrl,
      condition: l.condition,
      finish: l.finish,
      language: l.language,
      unitPriceCents: l.priceCents,
      available: l.quantity,
    });
    byName.set(key, list);
  }
  const offersByLine = lines.map((l) => byName.get(normalizeName(l.name)) ?? []);

  const lowestCost = planLowestCost(lines, offersByLine);
  const fewestStores = planFewestStores(lines, offersByLine);
  const notFound = lines.filter((_, i) => offersByLine[i].length === 0).map((l) => ({ name: l.name, quantity: l.quantity }));

  return NextResponse.json({
    requested: { lines: lines.length, units: lines.reduce((s, l) => s + l.quantity, 0) },
    ignored,
    notFound,
    options: { lowestCost, fewestStores },
  });
}
