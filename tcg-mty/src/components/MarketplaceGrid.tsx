"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { GAMES, GAME_LABEL, LANGUAGES, LANGUAGE_LABEL, formatMXN } from "@/lib/config";
import { CardImage } from "@/components/CardImage";
import { ConditionBadge, FinishBadge, GameBadge, IndexedBadge, LanguageBadge, StoreBadge } from "@/components/CardBadges";
import { EmptyState, input } from "@/components/ui";

export type MarketListing = {
  id: string;
  game: string;
  cardName: string;
  setName: string;
  setCode: string;
  imageUrl: string;
  language: string;
  condition: string;
  finish: string;
  priceCents: number;
  pricingMode: string;
  indexPct: number;
  quantity: number;
  storeId: string;
  storeName: string;
  storeZone: string;
  sellerId: string;
  sellerName: string;
  createdAt: string;
};

type Props = {
  listings: MarketListing[];
  stores: { id: string; name: string; zone: string }[];
  currentUserId: string | null;
  currentUserName: string | null;
  rate: number;
};

const SORTS = [
  { value: "new", label: "Más recientes" },
  { value: "price-asc", label: "Precio: menor a mayor" },
  { value: "price-desc", label: "Precio: mayor a menor" },
];

function normalize(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export function MarketplaceGrid({ listings, stores, currentUserId, currentUserName, rate }: Props) {
  const [query, setQuery] = useState("");
  const [game, setGame] = useState("");
  const [conditions, setConditions] = useState<string[]>([]);
  const [storeId, setStoreId] = useState("");
  const [foilOnly, setFoilOnly] = useState(false);
  const [language, setLanguage] = useState("");
  const [sort, setSort] = useState("new");
  const [showFilters, setShowFilters] = useState(false);

  const filtered = useMemo(() => {
    const q = normalize(query.trim());
    const out = listings.filter((l) => {
      if (q && !normalize(`${l.cardName} ${l.setName} ${l.setCode} ${l.sellerName} ${GAME_LABEL[l.game]}`).includes(q)) return false;
      if (game && l.game !== game) return false;
      if (conditions.length && !conditions.includes(l.condition)) return false;
      if (storeId && l.storeId !== storeId) return false;
      if (foilOnly && l.finish !== "FOIL") return false;
      if (language && l.language !== language) return false;
      return true;
    });
    if (sort === "price-asc") out.sort((a, b) => a.priceCents - b.priceCents);
    if (sort === "price-desc") out.sort((a, b) => b.priceCents - a.priceCents);
    return out;
  }, [listings, query, game, conditions, storeId, foilOnly, language, sort]);

  const activeFilters = conditions.length + (storeId ? 1 : 0) + (foilOnly ? 1 : 0) + (language ? 1 : 0);

  function clear() {
    setConditions([]);
    setStoreId("");
    setFoilOnly(false);
    setLanguage("");
  }

  const chip = (active: boolean) =>
    `shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
      active ? "border-gold/60 bg-gold/15 text-gold" : "border-line bg-white/[0.03] text-white/60 hover:text-white"
    }`;

  return (
    <div>
      <div className="mb-5">
        <p className="mb-1 text-xs font-semibold tracking-wider text-gold/90 uppercase">{currentUserName ? `Hola, ${currentUserName}` : "Monterrey, N.L."}</p>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Marketplace Monterrey</h1>
        <p className="mt-1 text-sm text-white/55">Magic · Pokémon · Yu-Gi-Oh! · One Piece — Escrow y entrega en tiendas de MTY · 1 USD = ${rate.toFixed(2)} MXN</p>
      </div>

      <div className="sticky top-12 z-30 -mx-4 mb-5 border-b border-line bg-ink/85 px-4 py-3 backdrop-blur-xl sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-white/35" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar carta, edición, juego o vendedor…" className={`${input} pl-10`} />
            {query && (
              <button type="button" onClick={() => setQuery("")} className="absolute top-1/2 right-3 -translate-y-1/2 text-white/40 hover:text-white" aria-label="Limpiar búsqueda">
                <X className="size-4" />
              </button>
            )}
          </div>
          <button type="button" onClick={() => setShowFilters((v) => !v)} className={`relative ${chip(showFilters)} rounded-xl! px-3!`} aria-label="Filtros">
            <SlidersHorizontal className="size-4" />
            {activeFilters > 0 && <span className="absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full bg-gold text-[10px] font-bold text-ink">{activeFilters}</span>}
          </button>
        </div>

        <div className="scrollbar-none mt-3 flex items-center gap-2 overflow-x-auto">
          <button type="button" className={chip(game === "")} onClick={() => setGame("")}>
            Todos
          </button>
          {GAMES.map((g) => (
            <button key={g} type="button" className={chip(game === g)} onClick={() => setGame((cur) => (cur === g ? "" : g))}>
              {GAME_LABEL[g]}
            </button>
          ))}
        </div>

        <div className={`${showFilters ? "mt-3 flex" : "hidden"} flex-col gap-3 sm:mt-3 sm:flex`}>
          <div className="scrollbar-none flex items-center gap-2 overflow-x-auto">
            {["NM", "LP", "MP"].map((c) => (
              <button key={c} type="button" className={chip(conditions.includes(c))} onClick={() => setConditions((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]))}>
                {c}
              </button>
            ))}
            <span className="h-5 w-px shrink-0 bg-line" />
            <button type="button" className={chip(foilOnly)} onClick={() => setFoilOnly((v) => !v)}>
              ✦ Solo Foil/Holo
            </button>
            {LANGUAGES.map((l) => (
              <button key={l} type="button" className={chip(language === l)} onClick={() => setLanguage((cur) => (cur === l ? "" : l))}>
                {LANGUAGE_LABEL[l]}
              </button>
            ))}
            <span className="h-5 w-px shrink-0 bg-line" />
            {stores.map((s) => (
              <button key={s.id} type="button" className={chip(storeId === s.id)} onClick={() => setStoreId((cur) => (cur === s.id ? "" : s.id))}>
                {s.name}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between gap-3 text-xs text-white/45">
            <span>
              {filtered.length} {filtered.length === 1 ? "carta" : "cartas"} disponibles
              {activeFilters > 0 && (
                <button type="button" onClick={clear} className="ml-2 text-gold hover:underline">
                  Limpiar filtros
                </button>
              )}
            </span>
            <select value={sort} onChange={(e) => setSort(e.target.value)} className="rounded-lg border border-line bg-panel-2 px-2 py-1 text-xs text-white/80 outline-none">
              {SORTS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={<Search className="size-8" />} title="Sin resultados">
          Prueba con otro nombre o quita algunos filtros.
        </EmptyState>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4">
          {filtered.map((l) => (
            <ListingCard key={l.id} listing={l} mine={l.sellerId === currentUserId} />
          ))}
        </div>
      )}
    </div>
  );
}

function ListingCard({ listing: l, mine }: { listing: MarketListing; mine: boolean }) {
  return (
    <Link href={`/carta/${l.id}`} className="group flex flex-col rounded-2xl border border-line bg-panel p-2 transition hover:-translate-y-0.5 hover:border-white/20 hover:bg-panel-2 sm:p-2.5">
      <div className="relative">
        <CardImage src={l.imageUrl} alt={l.cardName} foil={l.finish === "FOIL"} />
        {mine && <span className="absolute top-2 left-2 z-10 rounded-md bg-ink/80 px-1.5 py-0.5 text-[10px] font-semibold text-gold backdrop-blur">Tu publicación</span>}
        {l.quantity > 1 && <span className="absolute top-2 right-2 z-10 rounded-md bg-ink/80 px-1.5 py-0.5 text-[10px] font-semibold backdrop-blur">×{l.quantity}</span>}
      </div>
      <div className="flex flex-1 flex-col px-1 pt-2.5 pb-1">
        <p className="truncate text-sm leading-tight font-semibold">{l.cardName}</p>
        <p className="mt-0.5 truncate text-[11px] text-white/45">
          {l.setName} · <span className="uppercase">{l.setCode}</span>
        </p>
        <div className="mt-2 flex flex-wrap gap-1">
          <GameBadge game={l.game} />
          <ConditionBadge condition={l.condition} />
          <FinishBadge finish={l.finish} game={l.game} />
          <LanguageBadge language={l.language} />
        </div>
        <div className="mt-auto pt-2.5">
          <p className="flex flex-wrap items-center gap-1.5 text-lg font-bold tracking-tight tabular-nums">
            {formatMXN(l.priceCents)}
            {l.pricingMode === "INDEXED_USD" && <IndexedBadge indexPct={l.indexPct} />}
          </p>
          <StoreBadge name={l.storeName} zone={l.storeZone} />
        </div>
      </div>
    </Link>
  );
}
