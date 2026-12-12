"use client";

import { useState, useTransition } from "react";
import { AlertTriangle, ListPlus, Loader2, MapPin, PiggyBank, Store, Wand2 } from "lucide-react";
import { addManyToCart } from "@/lib/cart-actions";
import { GAMES, GAME_LABEL, formatMXN } from "@/lib/config";
import { Panel, btn, input } from "@/components/ui";
import type { Plan } from "@/lib/decklist";

type ImportResponse = {
  requested: { lines: number; units: number };
  ignored: string[];
  notFound: { name: string; quantity: number }[];
  options: { lowestCost: Plan; fewestStores: Plan };
};

const EXAMPLE = `1 Sol Ring (CMM)
4 Lightning Bolt
1 Rhystic Study *F*
1 Cyclonic Rift`;

export function DecklistImporter() {
  const [text, setText] = useState("");
  const [game, setGame] = useState("MTG");
  const [result, setResult] = useState<ImportResponse | null>(null);
  const [strategy, setStrategy] = useState<"lowestCost" | "fewestStores">("lowestCost");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [adding, startTransition] = useTransition();

  async function analyze() {
    setError(null);
    setMessage(null);
    setLoading(true);
    try {
      const res = await fetch("/api/cart/import-list", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, game }) });
      const data = (await res.json()) as ImportResponse & { error?: string };
      if (!res.ok) throw new Error(data.error ?? "No pudimos analizar la lista.");
      setResult(data);
    } catch (e) {
      setResult(null);
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  const plan = result?.options[strategy];

  function addAll() {
    if (!plan) return;
    const items = plan.lines.flatMap((l) => l.picks.map((p) => ({ listingId: p.listingId, quantity: p.quantity })));
    startTransition(async () => {
      const res = await addManyToCart(items);
      setMessage(res.skipped ? `${res.message} ${res.skipped} ya no estaban disponibles.` : res.message);
      if (res.added) setResult(null);
    });
  }

  return (
    <Panel className="p-4">
      <p className="mb-1 flex items-center gap-1.5 text-sm font-semibold">
        <Wand2 className="size-4 text-gold" /> Importar lista al carrito
      </p>
      <p className="mb-3 text-xs text-white/50">Pega tu lista de Moxfield, ManaBox o Arena. Buscamos copias en venta en Monterrey.</p>
      <div className="mb-2 flex gap-1.5">
        {GAMES.map((g) => (
          <button
            key={g}
            type="button"
            onClick={() => setGame(g)}
            className={`rounded-lg px-2 py-1 text-[11px] font-semibold ${game === g ? "bg-white text-ink" : "bg-white/[0.04] text-white/55 hover:text-white"}`}
          >
            {GAME_LABEL[g]}
          </button>
        ))}
      </div>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={7} placeholder={EXAMPLE} className={`${input} font-mono text-xs`} />
      <button type="button" onClick={analyze} disabled={loading || !text.trim()} className={`${btn.secondary} mt-2 w-full`}>
        {loading ? <Loader2 className="size-4 animate-spin" /> : <ListPlus className="size-4" />}
        Buscar en Monterrey
      </button>
      {error && <p className="mt-2 text-sm text-rose-300">{error}</p>}
      {message && <p className="mt-2 rounded-lg bg-emerald-400/10 px-3 py-2 text-sm text-emerald-200">{message}</p>}

      {result && plan && (
        <div className="mt-4">
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ["lowestCost", "Menor costo", PiggyBank, result.options.lowestCost],
                ["fewestStores", "Menos tiendas", Store, result.options.fewestStores],
              ] as const
            ).map(([key, label, Icon, option]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStrategy(key)}
                className={`rounded-xl border p-2.5 text-left transition ${strategy === key ? "border-gold/60 bg-gold/10" : "border-line hover:bg-white/[0.04]"}`}
              >
                <span className="flex items-center gap-1.5 text-xs font-semibold">
                  <Icon className="size-3.5" /> {label}
                </span>
                <span className="mt-1 block text-base font-bold tabular-nums">{formatMXN(option.totalCents)}</span>
                <span className="block text-[10px] text-white/50">
                  {option.units}/{result.requested.units} cartas · {option.stores.length} {option.stores.length === 1 ? "tienda" : "tiendas"}
                </span>
              </button>
            ))}
          </div>

          <div className="mt-3 space-y-1.5">
            {plan.stores.map((s) => (
              <p key={s.id} className="flex items-center justify-between gap-2 text-xs text-white/60">
                <span className="flex items-center gap-1">
                  <MapPin className="size-3 text-gold" /> {s.name} · {s.zone}
                </span>
                <span className="tabular-nums">
                  {s.units} · {formatMXN(s.subtotalCents)}
                </span>
              </p>
            ))}
          </div>

          <ul className="mt-3 max-h-64 space-y-1 overflow-y-auto border-t border-line pt-3 text-xs">
            {plan.lines.map((l) => (
              <li key={l.requested.raw} className="flex items-start justify-between gap-2">
                <span className="min-w-0">
                  <span className={l.missing ? "text-white/50" : ""}>
                    {l.requested.quantity}× {l.requested.name}
                  </span>
                  {l.picks.map((p) => (
                    <span key={p.listingId} className="block truncate text-[10px] text-white/40">
                      {p.quantity}× {p.setCode} {p.condition} {p.finish === "FOIL" ? "Foil" : ""} · {p.storeName}
                      {!p.exactSet && " · otra edición"}
                    </span>
                  ))}
                </span>
                <span className={`shrink-0 tabular-nums ${l.missing ? "text-amber-300" : "text-white/70"}`}>
                  {l.missing ? `faltan ${l.missing}` : formatMXN(l.picks.reduce((s, p) => s + p.unitPriceCents * p.quantity, 0))}
                </span>
              </li>
            ))}
          </ul>

          {(result.notFound.length > 0 || plan.missingUnits > 0) && (
            <p className="mt-3 flex gap-1.5 rounded-lg bg-amber-400/10 px-3 py-2 text-[11px] text-amber-100">
              <AlertTriangle className="size-3.5 shrink-0" />
              Sin stock local: {plan.missingUnits} cartas
              {result.notFound.length > 0 && ` (${result.notFound.slice(0, 6).map((n) => n.name).join(", ")}${result.notFound.length > 6 ? "…" : ""})`}.
            </p>
          )}
          {result.ignored.length > 0 && <p className="mt-2 text-[10px] text-white/35">Líneas no reconocidas: {result.ignored.slice(0, 3).join(" · ")}</p>}

          <button type="button" onClick={addAll} disabled={adding || plan.units === 0} className={`${btn.primary} mt-3 w-full`}>
            {adding ? <Loader2 className="size-4 animate-spin" /> : <ListPlus className="size-4" />}
            Agregar {plan.units} cartas al carrito · {formatMXN(plan.totalCents)}
          </button>
        </div>
      )}
    </Panel>
  );
}
