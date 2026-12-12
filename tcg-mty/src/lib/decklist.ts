export type DecklistLine = {
  raw: string;
  quantity: number;
  name: string;
  setCode: string | null;
  foil: boolean;
};

const SECTION = /^(deck|mainboard|main|sideboard|commander|companion|maybeboard|tokens?|considering|about|name\s.*)\s*:?\s*$/i;

/**
 * Parses Moxfield / ManaBox / Arena / MTGO style lists:
 *   "1 Sol Ring (CMM) 410", "4x Lightning Bolt", "1 Rhystic Study *F*", "Sol Ring".
 * Merges duplicated names (same set + finish) and ignores comments and section headers.
 */
export function parseDecklist(text: string): { lines: DecklistLine[]; ignored: string[] } {
  const merged = new Map<string, DecklistLine>();
  const ignored: string[] = [];
  for (const rawLine of text.split(/\r?\n/).slice(0, 400)) {
    const raw = rawLine.trim();
    if (!raw || raw.startsWith("//") || raw.startsWith("#") || SECTION.test(raw)) continue;
    let rest = raw.replace(/^SB:\s*/i, "");
    let foil = false;
    if (/\s\*[FE]\*\s*$/i.test(rest)) {
      foil = true;
      rest = rest.replace(/\s\*[FE]\*\s*$/i, "");
    }
    const qty = rest.match(/^(\d{1,3})\s*x?\s+(.+)$/i);
    const quantity = qty ? Number(qty[1]) : 1;
    rest = qty ? qty[2] : rest;
    let setCode: string | null = null;
    const set = rest.match(/^(.+?)\s+[([]([A-Za-z0-9]{2,6})[)\]](?:\s+[\w★-]+)?\s*$/);
    if (set) {
      rest = set[1];
      setCode = set[2].toUpperCase();
    }
    const name = rest.replace(/\s+\/\/\s+.*$/, "").trim();
    if (!name || quantity < 1 || name.length > 141) {
      ignored.push(raw);
      continue;
    }
    const key = `${normalizeName(name)}|${setCode ?? ""}|${foil}`;
    const existing = merged.get(key);
    if (existing) existing.quantity = Math.min(existing.quantity + quantity, 999);
    else merged.set(key, { raw, quantity: Math.min(quantity, 999), name, setCode, foil });
  }
  return { lines: [...merged.values()], ignored };
}

export function normalizeName(name: string) {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+\/\/\s+.*$/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export type Offer = {
  listingId: string;
  storeId: string;
  storeName: string;
  storeZone: string;
  sellerName: string;
  cardName: string;
  setCode: string;
  setName: string;
  imageUrl: string;
  condition: string;
  finish: string;
  language: string;
  unitPriceCents: number;
  available: number;
};

export type Pick = Offer & { quantity: number; exactSet: boolean };

export type PlanLine = {
  requested: DecklistLine;
  picks: Pick[];
  fulfilled: number;
  missing: number;
};

export type Plan = {
  strategy: "LOWEST_COST" | "FEWEST_STORES";
  lines: PlanLine[];
  totalCents: number;
  units: number;
  missingUnits: number;
  stores: { id: string; name: string; zone: string; units: number; subtotalCents: number }[];
};

function preferenceRank(line: DecklistLine, offer: Offer) {
  const setPenalty = line.setCode && offer.setCode.toUpperCase() !== line.setCode ? 1 : 0;
  const foilPenalty = line.foil !== (offer.finish === "FOIL") ? 1 : 0;
  return setPenalty * 2 + foilPenalty;
}

/** Greedy cheapest fill for one line, restricted to allowed stores and remaining stock. */
function fillLine(line: DecklistLine, offers: Offer[], stock: Map<string, number>, allowed: Set<string> | null): Pick[] {
  const sorted = offers
    .filter((o) => !allowed || allowed.has(o.storeId))
    .sort((a, b) => preferenceRank(line, a) - preferenceRank(line, b) || a.unitPriceCents - b.unitPriceCents);
  const picks: Pick[] = [];
  let need = line.quantity;
  for (const offer of sorted) {
    if (need === 0) break;
    const left = stock.get(offer.listingId) ?? 0;
    if (left <= 0) continue;
    const take = Math.min(left, need);
    stock.set(offer.listingId, left - take);
    need -= take;
    picks.push({ ...offer, quantity: take, exactSet: !line.setCode || offer.setCode.toUpperCase() === line.setCode });
  }
  return picks;
}

function buildPlan(strategy: Plan["strategy"], lines: DecklistLine[], offersByLine: Offer[][], allowed: Set<string> | null): Plan {
  const stock = new Map<string, number>();
  for (const offers of offersByLine) for (const o of offers) stock.set(o.listingId, o.available);
  const planLines: PlanLine[] = lines.map((line, i) => {
    const picks = fillLine(line, offersByLine[i], stock, allowed);
    const fulfilled = picks.reduce((s, p) => s + p.quantity, 0);
    return { requested: line, picks, fulfilled, missing: line.quantity - fulfilled };
  });
  const storeMap = new Map<string, Plan["stores"][number]>();
  for (const l of planLines) {
    for (const p of l.picks) {
      const entry = storeMap.get(p.storeId) ?? { id: p.storeId, name: p.storeName, zone: p.storeZone, units: 0, subtotalCents: 0 };
      entry.units += p.quantity;
      entry.subtotalCents += p.quantity * p.unitPriceCents;
      storeMap.set(p.storeId, entry);
    }
  }
  const stores = [...storeMap.values()].sort((a, b) => b.units - a.units);
  return {
    strategy,
    lines: planLines,
    totalCents: stores.reduce((s, st) => s + st.subtotalCents, 0),
    units: planLines.reduce((s, l) => s + l.fulfilled, 0),
    missingUnits: planLines.reduce((s, l) => s + l.missing, 0),
    stores,
  };
}

export function planLowestCost(lines: DecklistLine[], offersByLine: Offer[][]): Plan {
  return buildPlan("LOWEST_COST", lines, offersByLine, null);
}

/**
 * Minimizes the number of pickup stores while keeping the maximum achievable coverage.
 * Exact search over store subsets when there are ≤ 14 candidate stores, greedy set-cover otherwise.
 */
export function planFewestStores(lines: DecklistLine[], offersByLine: Offer[][]): Plan {
  const storeIds = [...new Set(offersByLine.flat().map((o) => o.storeId))];
  const full = buildPlan("FEWEST_STORES", lines, offersByLine, null);
  if (storeIds.length <= 1) return full;

  const better = (a: Plan, b: Plan) =>
    a.units !== b.units ? a.units > b.units : a.stores.length !== b.stores.length ? a.stores.length < b.stores.length : a.totalCents < b.totalCents;

  if (storeIds.length <= 14) {
    let best: Plan | null = null;
    for (let mask = 1; mask < 1 << storeIds.length; mask++) {
      const allowed = new Set(storeIds.filter((_, i) => mask & (1 << i)));
      if (best && allowed.size > best.stores.length && best.units === full.units) continue;
      const plan = buildPlan("FEWEST_STORES", lines, offersByLine, allowed);
      if (!best || better(plan, best)) best = plan;
    }
    return best ?? full;
  }

  const chosen = new Set<string>();
  let current = buildPlan("FEWEST_STORES", lines, offersByLine, chosen);
  while (current.units < full.units) {
    let bestNext: Plan | null = null;
    let bestStore = "";
    for (const id of storeIds) {
      if (chosen.has(id)) continue;
      const plan = buildPlan("FEWEST_STORES", lines, offersByLine, new Set([...chosen, id]));
      if (!bestNext || plan.units > bestNext.units || (plan.units === bestNext.units && plan.totalCents < bestNext.totalCents)) {
        bestNext = plan;
        bestStore = id;
      }
    }
    if (!bestNext || bestNext.units === current.units) break;
    chosen.add(bestStore);
    current = bestNext;
  }
  return current;
}
