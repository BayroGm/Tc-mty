"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Search, X } from "lucide-react";
import { GAMES, GAME_LABEL, formatUSD, type GameId } from "@/lib/config";
import { CardImage } from "@/components/CardImage";
import { input } from "@/components/ui";

export type PickedPrinting = {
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
};

/** Game tabs + live name autocomplete + printing grid, backed by /api/catalog. */
export function CardPrintingPicker({ value, onChange, initialGame = "MTG" }: { value: PickedPrinting | null; onChange: (p: PickedPrinting | null) => void; initialGame?: GameId }) {
  const [game, setGame] = useState<GameId>(value?.game ?? initialGame);
  const [query, setQuery] = useState(value?.name ?? "");
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [printings, setPrintings] = useState<PickedPrinting[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const trimmed = query.trim();
  const searchable = trimmed.length >= 2 && !(value && trimmed === value.name);

  useEffect(() => {
    if (!searchable) return;
    const timer = setTimeout(async () => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setLoading(true);
      try {
        const res = await fetch(`/api/catalog/autocomplete?game=${game}&q=${encodeURIComponent(trimmed)}`, { signal: ctrl.signal });
        const data = (await res.json()) as { data?: string[]; error?: string };
        if (!res.ok) throw new Error(data.error);
        setSuggestions(data.data ?? []);
        setOpen(true);
        setError(null);
      } catch (e) {
        if ((e as Error).name !== "AbortError") setError("No se pudo consultar el catálogo. Intenta de nuevo.");
      } finally {
        setLoading(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [trimmed, searchable, game]);

  function switchGame(next: GameId) {
    abortRef.current?.abort();
    setGame(next);
    setQuery("");
    setSuggestions([]);
    setPrintings([]);
    onChange(null);
  }

  async function pickName(name: string) {
    setQuery(name);
    setOpen(false);
    setLoading(true);
    setPrintings([]);
    onChange(null);
    try {
      const res = await fetch(`/api/catalog/printings?game=${game}&name=${encodeURIComponent(name)}`);
      const data = (await res.json()) as { data?: PickedPrinting[]; error?: string };
      if (!res.ok) throw new Error(data.error);
      const list = data.data ?? [];
      setPrintings(list);
      onChange(list.find((p) => p.refPriceUsdCents || p.refPriceFoilUsdCents) ?? list[0] ?? null);
      setError(list.length ? null : "El catálogo no devolvió impresiones para esta carta.");
    } catch {
      setError("No se pudieron cargar las impresiones.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="scrollbar-none flex gap-1.5 overflow-x-auto">
        {GAMES.map((g) => (
          <button
            key={g}
            type="button"
            onClick={() => g !== game && switchGame(g)}
            className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${game === g ? "border-gold/60 bg-gold/15 text-gold" : "border-line text-white/60 hover:text-white"}`}
          >
            {GAME_LABEL[g]}
          </button>
        ))}
      </div>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-white/35" />
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (value && e.target.value !== value.name) onChange(null);
          }}
          onFocus={() => suggestions.length > 0 && searchable && setOpen(true)}
          placeholder="Nombre de la carta"
          className={`${input} pr-10 pl-10`}
          autoComplete="off"
        />
        <span className="absolute top-1/2 right-3 -translate-y-1/2 text-white/40">
          {loading ? (
            <Loader2 className="size-4 animate-spin" />
          ) : query ? (
            <button type="button" onClick={() => switchGame(game)} aria-label="Limpiar">
              <X className="size-4" />
            </button>
          ) : null}
        </span>
        {open && searchable && suggestions.length > 0 && (
          <ul className="absolute inset-x-0 top-full z-30 mt-1.5 max-h-64 overflow-y-auto rounded-xl border border-line bg-panel-2 shadow-2xl shadow-black/50">
            {suggestions.map((s) => (
              <li key={s}>
                <button type="button" onClick={() => pickName(s)} className="block w-full px-4 py-2.5 text-left text-sm hover:bg-white/[0.06]">
                  {s}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {error && <p className="text-sm text-rose-300">{error}</p>}
      {printings.length > 0 && (
        <div className="scrollbar-none flex gap-2 overflow-x-auto pb-1">
          {printings.map((p) => {
            const active = value?.externalId === p.externalId;
            const ref = p.refPriceUsdCents ?? p.refPriceFoilUsdCents;
            return (
              <button
                key={p.externalId}
                type="button"
                onClick={() => onChange(p)}
                className={`w-24 shrink-0 rounded-xl border p-1.5 text-left transition ${active ? "border-gold bg-gold/10" : "border-line hover:border-white/30"}`}
              >
                <CardImage src={p.imageUrl} alt={p.name} />
                <p className="mt-1 truncate text-[10px] font-semibold">{p.setCode} #{p.collectorNumber}</p>
                <p className="text-[10px] text-white/45">{ref ? formatUSD(ref) : "Sin ref."}</p>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
