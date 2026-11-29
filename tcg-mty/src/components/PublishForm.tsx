"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Loader2, Lock, Search, Sparkles, TrendingUp, Upload, X } from "lucide-react";
import { createListing } from "@/lib/actions";
import {
  CONDITION_FACTOR,
  FOIL_LABEL,
  GAMES,
  GAME_LABEL,
  LANGUAGES,
  LANGUAGE_LABEL,
  feeFor,
  formatBps,
  formatMXN,
  formatUSD,
  indexedPriceCents,
  usdCentsToMxnCents,
  type GameId,
} from "@/lib/config";
import { CardImage } from "@/components/CardImage";
import { Panel, btn, input } from "@/components/ui";

type Candidate = {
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

const PLACEHOLDER: Record<GameId, string> = {
  MTG: 'Ej. "Sol Ring" o "Rhystic Study"',
  POKEMON: 'Ej. "Charizard ex" o "Pikachu"',
  YUGIOH: 'Ej. "Ash Blossom" o "Dark Magician"',
  ONE_PIECE: 'Ej. "Shanks" o "Monkey.D.Luffy"',
};

const PROVIDER: Record<GameId, string> = {
  MTG: "Scryfall",
  POKEMON: "pokemontcg.io",
  YUGIOH: "YGOPRODeck",
  ONE_PIECE: "OPTCG API",
};

function refFor(c: Candidate | null, finish: string) {
  if (!c) return null;
  return finish === "FOIL" ? (c.refPriceFoilUsdCents ?? c.refPriceUsdCents) : (c.refPriceUsdCents ?? c.refPriceFoilUsdCents);
}

export function PublishForm({ stores, rate, feeBps }: { stores: { id: string; name: string; zone: string }[]; rate: number; feeBps: number }) {
  const [game, setGame] = useState<GameId>("MTG");
  const [query, setQuery] = useState("");
  const [rawSuggestions, setSuggestions] = useState<string[]>([]);
  const [searching, setSearching] = useState(false);
  const [openSuggest, setOpenSuggest] = useState(false);
  const [printings, setPrintings] = useState<Candidate[]>([]);
  const [loadingPrints, setLoadingPrints] = useState(false);
  const [selected, setSelected] = useState<Candidate | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [language, setLanguage] = useState("EN");
  const [condition, setCondition] = useState("NM");
  const [finish, setFinish] = useState("NORMAL");
  const [pricingMode, setPricingMode] = useState<"FIXED_MXN" | "INDEXED_USD">("FIXED_MXN");
  const [indexPct, setIndexPct] = useState(100);
  const [manualPrice, setManualPrice] = useState("");
  const [priceTouched, setPriceTouched] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [storeId, setStoreId] = useState(stores[0]?.id ?? "");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const abortRef = useRef<AbortController | null>(null);

  const trimmed = query.trim();
  const suggestions = trimmed.length < 2 || (selected && trimmed === selected.name) ? [] : rawSuggestions;

  useEffect(() => {
    if (trimmed.length < 2 || (selected && trimmed === selected.name)) return;
    const timer = setTimeout(async () => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setSearching(true);
      try {
        const res = await fetch(`/api/catalog/autocomplete?game=${game}&q=${encodeURIComponent(trimmed)}`, { signal: ctrl.signal });
        const data = (await res.json()) as { data?: string[]; error?: string };
        if (!res.ok) throw new Error(data.error);
        setSuggestions(data.data ?? []);
        setOpenSuggest(true);
        setCatalogError(null);
      } catch (e) {
        if ((e as Error).name !== "AbortError") setCatalogError(`No se pudo consultar ${PROVIDER[game]}. Intenta de nuevo.`);
      } finally {
        setSearching(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [trimmed, selected, game]);

  function reset(nextGame: GameId = game) {
    abortRef.current?.abort();
    setGame(nextGame);
    setQuery("");
    setSuggestions([]);
    setSelected(null);
    setPrintings([]);
    setManualPrice("");
    setPriceTouched(false);
    setCatalogError(null);
    setLanguage(nextGame === "ONE_PIECE" ? "JP" : "EN");
  }

  async function pickName(name: string) {
    setQuery(name);
    setOpenSuggest(false);
    setLoadingPrints(true);
    setPrintings([]);
    setSelected(null);
    setPriceTouched(false);
    try {
      const res = await fetch(`/api/catalog/printings?game=${game}&name=${encodeURIComponent(name)}`);
      const data = (await res.json()) as { data?: Candidate[]; error?: string };
      if (!res.ok) throw new Error(data.error);
      const list = data.data ?? [];
      setPrintings(list);
      selectPrinting(list.find((p) => p.refPriceUsdCents || p.refPriceFoilUsdCents) ?? list[0] ?? null);
      setCatalogError(list.length ? null : "El catálogo no devolvió impresiones para esta carta.");
    } catch {
      setCatalogError(`No se pudieron cargar las impresiones desde ${PROVIDER[game]}.`);
    } finally {
      setLoadingPrints(false);
    }
  }

  function selectPrinting(p: Candidate | null) {
    setSelected(p);
    setPriceTouched(false);
    if (!p) return;
    if (!p.finishes.includes(finish as "NORMAL" | "FOIL")) setFinish(p.finishes[0]);
  }

  const refUsd = refFor(selected, finish);
  const suggestedCents = refUsd !== null ? usdCentsToMxnCents(refUsd * CONDITION_FACTOR[condition], rate) : null;
  const indexedCents = refUsd !== null ? indexedPriceCents(refUsd, rate, indexPct) : null;
  const fixedPrice = !priceTouched && suggestedCents !== null ? String(suggestedCents / 100) : manualPrice;
  const effectiveMode = refUsd === null ? "FIXED_MXN" : pricingMode;
  const priceCents = effectiveMode === "INDEXED_USD" ? (indexedCents ?? 0) : Math.round((Number(fixedPrice) || 0) * 100);
  const fee = feeFor(priceCents, feeBps);

  function submit() {
    if (!selected) return;
    setError(null);
    startTransition(async () => {
      const res = await createListing({
        game,
        externalId: selected.externalId,
        name: selected.name,
        language,
        condition,
        finish,
        pricingMode: effectiveMode,
        pricePesos: Number(fixedPrice),
        indexPct,
        quantity,
        storeId,
        notes,
      });
      if (res && !res.ok) setError(res.message);
    });
  }

  const seg = (active: boolean) => `flex-1 rounded-lg px-3 py-2 text-sm font-semibold transition ${active ? "bg-white text-ink" : "text-white/60 hover:text-white"}`;
  const canFoil = selected ? selected.finishes.includes("FOIL") : true;
  const canNormal = selected ? selected.finishes.includes("NORMAL") : true;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-5">
        <div className="scrollbar-none flex gap-2 overflow-x-auto">
          {GAMES.map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => g !== game && reset(g)}
              className={`shrink-0 rounded-xl border px-4 py-2 text-sm font-semibold transition ${game === g ? "border-gold/60 bg-gold/15 text-gold" : "border-line bg-panel text-white/60 hover:text-white"}`}
            >
              {GAME_LABEL[g]}
            </button>
          ))}
        </div>

        <Panel className="p-4 sm:p-5">
          <label className="mb-2 block text-xs font-semibold tracking-wider text-white/40 uppercase">Nombre de la carta · {GAME_LABEL[game]}</label>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-white/35" />
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (selected && e.target.value !== selected.name) setSelected(null);
              }}
              onFocus={() => suggestions.length && setOpenSuggest(true)}
              placeholder={PLACEHOLDER[game]}
              className={`${input} pr-10 pl-10`}
              autoComplete="off"
            />
            <span className="absolute top-1/2 right-3 -translate-y-1/2 text-white/40">
              {searching || loadingPrints ? (
                <Loader2 className="size-4 animate-spin" />
              ) : query ? (
                <button type="button" onClick={() => reset()} aria-label="Limpiar">
                  <X className="size-4" />
                </button>
              ) : null}
            </span>
            {openSuggest && suggestions.length > 0 && (
              <ul className="absolute inset-x-0 top-full z-20 mt-1.5 overflow-hidden rounded-xl border border-line bg-panel-2 shadow-2xl shadow-black/50">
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
          {catalogError && <p className="mt-2 text-sm text-rose-300">{catalogError}</p>}
          <p className="mt-2 text-[11px] text-white/35">Datos, imágenes y precio USD de referencia en vivo desde {PROVIDER[game]}. Se guardan en el catálogo local.</p>
        </Panel>

        {printings.length > 0 && (
          <Panel className="p-4 sm:p-5">
            <p className="mb-3 text-xs font-semibold tracking-wider text-white/40 uppercase">Impresión · {printings.length} opciones</p>
            <div className="scrollbar-none -mx-1 flex gap-2.5 overflow-x-auto px-1 pb-1">
              {printings.map((p) => {
                const ref = p.refPriceUsdCents ?? p.refPriceFoilUsdCents;
                return (
                  <button
                    key={p.externalId}
                    type="button"
                    onClick={() => selectPrinting(p)}
                    className={`w-24 shrink-0 rounded-xl p-1 text-left transition ${selected?.externalId === p.externalId ? "bg-gold/20 ring-2 ring-gold" : "hover:bg-white/[0.05]"}`}
                  >
                    <CardImage src={p.imageUrl.replace("/normal/", "/small/")} alt={p.setName} />
                    <p className="mt-1 truncate text-[10px] font-semibold uppercase">{p.collectorNumber}</p>
                    <p className="truncate text-[10px] text-white/45">{p.rarity}</p>
                    <p className="truncate text-[10px] text-white/45">{ref ? formatUSD(ref) : "Sin precio"}</p>
                  </button>
                );
              })}
            </div>
          </Panel>
        )}

        <Panel className={`space-y-5 p-4 sm:p-5 ${selected ? "" : "pointer-events-none opacity-40"}`}>
          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <p className="mb-2 text-xs font-semibold tracking-wider text-white/40 uppercase">Idioma</p>
              <div className="flex rounded-xl border border-line bg-panel-2 p-1">
                {LANGUAGES.map((l) => (
                  <button key={l} type="button" className={seg(language === l)} onClick={() => setLanguage(l)}>
                    {LANGUAGE_LABEL[l]}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="mb-2 text-xs font-semibold tracking-wider text-white/40 uppercase">Acabado</p>
              <div className="flex rounded-xl border border-line bg-panel-2 p-1">
                <button type="button" disabled={!canNormal} className={`${seg(finish === "NORMAL")} disabled:opacity-30`} onClick={() => setFinish("NORMAL")}>
                  Normal
                </button>
                <button type="button" disabled={!canFoil} className={`${seg(finish === "FOIL")} disabled:opacity-30`} onClick={() => setFinish("FOIL")}>
                  <span className="inline-flex items-center gap-1">
                    <Sparkles className="size-3.5" /> {FOIL_LABEL[game]}
                  </span>
                </button>
              </div>
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs font-semibold tracking-wider text-white/40 uppercase">Condición</p>
            <div className="flex rounded-xl border border-line bg-panel-2 p-1">
              {["NM", "LP", "MP", "HP"].map((c) => (
                <button key={c} type="button" className={seg(condition === c)} onClick={() => setCondition(c)}>
                  {c}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs font-semibold tracking-wider text-white/40 uppercase">Modo de precio</p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPricingMode("FIXED_MXN")}
                className={`rounded-xl border p-3 text-left transition ${effectiveMode === "FIXED_MXN" ? "border-gold/60 bg-gold/10" : "border-line hover:bg-white/[0.04]"}`}
              >
                <span className="flex items-center gap-1.5 text-sm font-semibold">
                  <Lock className="size-3.5" /> Precio fijo MXN
                </span>
                <span className="mt-0.5 block text-[11px] text-white/45">No cambia con el dólar.</span>
              </button>
              <button
                type="button"
                disabled={refUsd === null}
                onClick={() => setPricingMode("INDEXED_USD")}
                className={`rounded-xl border p-3 text-left transition disabled:opacity-40 ${effectiveMode === "INDEXED_USD" ? "border-emerald-400/60 bg-emerald-400/10" : "border-line hover:bg-white/[0.04]"}`}
              >
                <span className="flex items-center gap-1.5 text-sm font-semibold">
                  <TrendingUp className="size-3.5" /> Indexado a USD
                </span>
                <span className="mt-0.5 block text-[11px] text-white/45">{refUsd === null ? "Sin precio de referencia" : "Sigue el tipo de cambio del admin."}</span>
              </button>
            </div>
          </div>

          <div className="grid gap-5 sm:grid-cols-[1fr_120px]">
            {effectiveMode === "INDEXED_USD" && refUsd !== null ? (
              <div>
                <p className="mb-2 flex items-center justify-between text-xs font-semibold tracking-wider text-white/40 uppercase">
                  Índice sobre referencia
                  <span className="font-mono text-sm tracking-normal text-emerald-300">{indexPct}%</span>
                </p>
                <input type="range" min={50} max={200} step={5} value={indexPct} onChange={(e) => setIndexPct(Number(e.target.value))} className="w-full accent-emerald-400" />
                <p className="mt-1.5 text-[11px] text-white/45">
                  {formatUSD(refUsd)} × {indexPct}% × ${rate.toFixed(2)} = <b className="text-white">{formatMXN(indexedCents ?? 0)}</b>
                </p>
              </div>
            ) : (
              <div>
                <p className="mb-2 flex items-center justify-between text-xs font-semibold tracking-wider text-white/40 uppercase">
                  Precio (MXN)
                  {suggestedCents !== null && (
                    <button type="button" onClick={() => setPriceTouched(false)} className="font-medium tracking-normal text-gold normal-case hover:underline">
                      Sugerido {formatMXN(suggestedCents)}
                    </button>
                  )}
                </p>
                <div className="relative">
                  <span className="absolute top-1/2 left-3.5 -translate-y-1/2 text-sm text-white/40">$</span>
                  <input
                    type="number"
                    min={5}
                    step={5}
                    value={fixedPrice}
                    onChange={(e) => {
                      setManualPrice(e.target.value);
                      setPriceTouched(true);
                    }}
                    className={`${input} pl-7 tabular-nums`}
                  />
                </div>
                {refUsd !== null && (
                  <p className="mt-1.5 text-[11px] text-white/40">
                    Referencia {formatUSD(refUsd)} × {rate.toFixed(2)} × {CONDITION_FACTOR[condition]} ({condition})
                  </p>
                )}
              </div>
            )}
            <div>
              <p className="mb-2 text-xs font-semibold tracking-wider text-white/40 uppercase">Cantidad</p>
              <input type="number" min={1} max={99} value={quantity} onChange={(e) => setQuantity(Number(e.target.value))} className={input} />
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs font-semibold tracking-wider text-white/40 uppercase">Tienda de entrega preferida</p>
            <div className="grid grid-cols-2 gap-2">
              {stores.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStoreId(s.id)}
                  className={`rounded-xl border px-3 py-2.5 text-left text-sm transition ${storeId === s.id ? "border-gold/60 bg-gold/10" : "border-line hover:bg-white/[0.04]"}`}
                >
                  <span className="block font-semibold">{s.name}</span>
                  <span className="block text-[11px] text-white/45">{s.zone}</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs font-semibold tracking-wider text-white/40 uppercase">Notas (opcional)</p>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={240} placeholder="Ej. Recién sacada de sobre, guardada en sleeve." className={input} />
          </div>
        </Panel>
      </div>

      <div className="lg:sticky lg:top-16 lg:self-start">
        <Panel className="p-4">
          <p className="mb-3 text-xs font-semibold tracking-wider text-white/40 uppercase">Vista previa</p>
          {selected ? (
            <>
              <CardImage src={selected.imageUrl} alt={selected.name} foil={finish === "FOIL"} />
              <p className="mt-3 font-semibold">{selected.name}</p>
              <p className="text-xs text-white/45">
                {GAME_LABEL[game]} · {selected.setName} · {selected.collectorNumber}
              </p>
              <div className="mt-3 space-y-1 rounded-xl bg-white/[0.03] p-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-white/55">Precio {effectiveMode === "INDEXED_USD" ? "(hoy)" : ""}</span>
                  <span className="tabular-nums">{formatMXN(priceCents)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-white/55">Comisión {formatBps(feeBps)}</span>
                  <span className="text-rose-300 tabular-nums">−{formatMXN(fee)}</span>
                </div>
                <div className="flex justify-between border-t border-line pt-1 font-semibold">
                  <span>Recibes</span>
                  <span className="text-emerald-300 tabular-nums">{formatMXN(priceCents - fee)}</span>
                </div>
              </div>
            </>
          ) : (
            <div className="grid aspect-[488/680] place-items-center rounded-xl border border-dashed border-line px-4 text-center text-sm text-white/35">Busca una carta para ver la vista previa</div>
          )}
          {error && <p className="mt-3 rounded-lg bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{error}</p>}
          <button type="button" disabled={!selected || pending || priceCents < 500} onClick={submit} className={`${btn.primary} mt-4 w-full py-3`}>
            {pending ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
            Publicar en Marketplace
          </button>
        </Panel>
      </div>
    </div>
  );
}
