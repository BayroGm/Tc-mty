"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { BellPlus, Loader2 } from "lucide-react";
import { CONDITIONS, LANGUAGES, LANGUAGE_LABEL, formatMXN, usdCentsToMxnCents } from "@/lib/config";
import { apiRequest } from "@/lib/api-client";
import { btn, input } from "@/components/ui";

export type AlertCard = {
  game: string;
  externalId: string;
  name: string;
  setCode: string;
  refPriceUsdCents: number | null;
  refPriceFoilUsdCents: number | null;
  finishes: ("NORMAL" | "FOIL")[];
};

type Created = { watch: { id: string }; currentMatches: number; cheapest: { listingId: string; priceCents: number } | null };

/** Rule editor for a price alert on one printing; posts to /api/price-watch. */
export function PriceAlertForm({
  card,
  rate,
  defaults,
  onCreated,
}: {
  card: AlertCard;
  rate: number;
  defaults?: { condition?: string; language?: string | null; finish?: string | null; targetCents?: number | null };
  onCreated?: (result: Created) => void;
}) {
  const [minCondition, setMinCondition] = useState(defaults?.condition ?? "LP");
  const [language, setLanguage] = useState<string>(defaults?.language ?? "");
  const [finish, setFinish] = useState<string>(defaults?.finish ?? "");
  const [anyPrinting, setAnyPrinting] = useState(false);
  const refFor = (f: string) => (f === "FOIL" ? (card.refPriceFoilUsdCents ?? card.refPriceUsdCents) : (card.refPriceUsdCents ?? card.refPriceFoilUsdCents));
  const ref = refFor(finish || "NORMAL");
  const [rule, setRule] = useState<"TARGET" | "PCT">(defaults?.targetCents || !ref ? "TARGET" : "PCT");
  const [targetPesos, setTargetPesos] = useState(defaults?.targetCents ? String(Math.round(defaults.targetCents / 100)) : ref ? String(Math.round(usdCentsToMxnCents(ref, rate) * 0.85) / 100) : "");
  const [pct, setPct] = useState(85);
  const [result, setResult] = useState<Created | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const refMxn = ref ? usdCentsToMxnCents(ref, rate) : null;
  const threshold = rule === "TARGET" ? Math.round((Number(targetPesos) || 0) * 100) : refMxn ? Math.round((refMxn * pct) / 100) : 0;
  const chip = (active: boolean) => `rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${active ? "border-gold/60 bg-gold/15 text-gold" : "border-line text-white/60 hover:text-white"}`;

  function submit() {
    setError(null);
    startTransition(async () => {
      const res = await apiRequest<Created>("/api/price-watch", {
        body: {
          game: card.game,
          externalId: card.externalId,
          name: card.name,
          anyPrinting,
          minCondition,
          language: language || null,
          finish: finish || null,
          targetPriceCents: rule === "TARGET" ? threshold : null,
          maxRefPct: rule === "PCT" ? pct : null,
        },
      });
      if (!res.ok) return setError(res.message);
      setResult(res.data);
      onCreated?.(res.data);
    });
  }

  if (result) {
    return (
      <div className="space-y-2 text-sm">
        <p className="rounded-lg bg-emerald-400/10 px-3 py-2 text-emerald-200">Alerta creada. Te avisaremos cuando {card.name} cueste {formatMXN(threshold)} o menos.</p>
        {result.currentMatches > 0 && result.cheapest && (
          <p className="text-xs text-white/60">
            Ya hay {result.currentMatches} copia(s) que cumplen.{" "}
            <Link href={`/comprar/${result.cheapest.listingId}`} className="font-semibold text-gold hover:underline">
              Ver la más barata ({formatMXN(result.cheapest.priceCents)})
            </Link>
          </p>
        )}
        <Link href="/watchlist" className={`${btn.secondary} w-full`}>
          Ver mi Watchlist
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex gap-1 rounded-xl bg-white/[0.05] p-1">
        <button type="button" onClick={() => setRule("TARGET")} className={`flex-1 rounded-lg px-2 py-1.5 text-xs font-semibold ${rule === "TARGET" ? "bg-white text-ink" : "text-white/60"}`}>
          Precio objetivo
        </button>
        <button type="button" disabled={!ref} onClick={() => setRule("PCT")} className={`flex-1 rounded-lg px-2 py-1.5 text-xs font-semibold disabled:opacity-40 ${rule === "PCT" ? "bg-white text-ink" : "text-white/60"}`}>
          % de referencia
        </button>
      </div>
      {rule === "TARGET" ? (
        <label className="block">
          <span className="mb-1 block text-[11px] text-white/50">Avísame cuando cueste como máximo (MXN)</span>
          <input type="number" min={1} step="1" value={targetPesos} onChange={(e) => setTargetPesos(e.target.value)} className={`${input} font-semibold tabular-nums`} />
        </label>
      ) : (
        <label className="block">
          <span className="mb-1 flex justify-between text-[11px] text-white/50">
            <span>Máximo {pct}% del precio de referencia</span>
            <span className="tabular-nums">{refMxn ? formatMXN(threshold) : "—"}</span>
          </span>
          <input type="range" min={10} max={150} step={5} value={pct} onChange={(e) => setPct(Number(e.target.value))} className="w-full accent-[var(--color-gold)]" />
          <span className="text-[10px] text-white/35">Referencia: {refMxn ? formatMXN(refMxn) : "sin precio"} (USD × tipo de cambio actual; se recalcula si cambia).</span>
        </label>
      )}
      <div>
        <p className="mb-1 text-[11px] text-white/50">Condición mínima</p>
        <div className="flex flex-wrap gap-1">
          {CONDITIONS.map((c) => (
            <button key={c} type="button" onClick={() => setMinCondition(c)} className={chip(minCondition === c)}>
              {c}+
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className="mb-1 block text-[11px] text-white/50">Idioma</span>
          <select value={language} onChange={(e) => setLanguage(e.target.value)} className={`${input} py-2 text-xs`}>
            <option value="">Cualquiera</option>
            {LANGUAGES.map((l) => (
              <option key={l} value={l}>
                {LANGUAGE_LABEL[l]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-[11px] text-white/50">Acabado</span>
          <select value={finish} onChange={(e) => setFinish(e.target.value)} className={`${input} py-2 text-xs`}>
            <option value="">Cualquiera</option>
            {card.finishes.map((f) => (
              <option key={f} value={f}>
                {f === "FOIL" ? "Foil" : "Normal"}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="flex items-center gap-2 text-xs text-white/65">
        <input type="checkbox" checked={anyPrinting} onChange={(e) => setAnyPrinting(e.target.checked)} className="size-4 accent-[var(--color-gold)]" />
        Cualquier edición de {card.name} (no solo {card.setCode})
      </label>
      {error && <p className="rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-rose-200">{error}</p>}
      <button type="button" onClick={submit} disabled={pending || threshold <= 0} className={`${btn.primary} w-full`}>
        {pending ? <Loader2 className="size-4 animate-spin" /> : <BellPlus className="size-4" />} Crear alerta · máx. {formatMXN(threshold)}
      </button>
    </div>
  );
}
