"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BellOff, BellRing, Loader2, Pause, Play, Plus, Trash2, Zap } from "lucide-react";
import { LANGUAGE_LABEL, formatMXN } from "@/lib/config";
import { apiRequest } from "@/lib/api-client";
import { CardImage } from "@/components/CardImage";
import { CardPrintingPicker, type PickedPrinting } from "@/components/CardPrintingPicker";
import { PriceAlertForm } from "@/components/PriceAlertForm";
import { GameBadge } from "@/components/CardBadges";
import { Panel, btn } from "@/components/ui";

export type WatchRow = {
  id: string;
  active: boolean;
  card: { name: string; setCode: string; game: string; imageUrl: string };
  anyPrinting: boolean;
  minCondition: string;
  language: string | null;
  finish: string | null;
  targetPriceCents: number | null;
  maxRefPct: number | null;
  thresholdCents: number | null;
  triggerCount: number;
  lastTriggeredAt: string | null;
  cheapest: { listingId: string; priceCents: number; condition: string; matches: boolean } | null;
  hits: { listingId: string; priceCents: number; at: string; available: boolean }[];
};

export function WatchlistManager({ watches, rate }: { watches: WatchRow[]; rate: number }) {
  const router = useRouter();
  const [creating, setCreating] = useState(watches.length === 0);
  const [picked, setPicked] = useState<PickedPrinting | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function mutate(id: string, method: "PATCH" | "DELETE", body?: unknown) {
    setBusy(id);
    setError(null);
    startTransition(async () => {
      const res = await apiRequest(`/api/price-watch/${id}`, { method, body });
      setBusy(null);
      if (!res.ok) setError(res.message);
      else router.refresh();
    });
  }

  return (
    <div className="space-y-5">
      <Panel className="p-4 sm:p-5">
        {creating ? (
          <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
            <div>
              <p className="mb-3 text-sm font-semibold">1. Elige la carta</p>
              <CardPrintingPicker value={picked} onChange={setPicked} />
            </div>
            <div>
              <p className="mb-3 text-sm font-semibold">2. Define la regla</p>
              {picked ? (
                <PriceAlertForm
                  key={picked.externalId}
                  card={picked}
                  rate={rate}
                  onCreated={() => {
                    setPicked(null);
                    setCreating(false);
                    router.refresh();
                  }}
                />
              ) : (
                <p className="text-sm text-white/45">Busca y selecciona una impresión para configurar la alerta.</p>
              )}
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setCreating(true)} className={btn.primary}>
            <Plus className="size-4" /> Nueva alerta
          </button>
        )}
      </Panel>

      {error && <p className="rounded-lg bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{error}</p>}

      {watches.length > 0 && (
        <div className="grid gap-3 md:grid-cols-2">
          {watches.map((w) => (
            <Panel key={w.id} className={`flex gap-3 p-3 ${w.active ? "" : "opacity-60"}`}>
              <div className="w-16 shrink-0">
                <CardImage src={w.card.imageUrl} alt={w.card.name} foil={w.finish === "FOIL"} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{w.card.name}</p>
                    <p className="text-[11px] text-white/45">
                      {w.anyPrinting ? "Cualquier edición" : w.card.setCode} · {w.minCondition}+{w.language ? ` · ${LANGUAGE_LABEL[w.language]}` : ""}
                      {w.finish ? ` · ${w.finish === "FOIL" ? "Foil" : "Normal"}` : ""}
                    </p>
                  </div>
                  <GameBadge game={w.card.game} />
                </div>
                <p className="mt-1.5 text-sm">
                  {w.active ? <BellRing className="mr-1 inline size-3.5 text-gold" /> : <BellOff className="mr-1 inline size-3.5 text-white/40" />}
                  Máx. <b className="tabular-nums">{w.thresholdCents !== null ? formatMXN(w.thresholdCents) : "—"}</b>
                  <span className="text-[11px] text-white/45">{w.maxRefPct !== null ? ` (${w.maxRefPct}% de referencia)` : " (precio objetivo)"}</span>
                </p>
                {w.cheapest ? (
                  <p className="mt-1 text-xs">
                    {w.cheapest.matches ? (
                      <Link href={`/comprar/${w.cheapest.listingId}`} className="inline-flex items-center gap-1 font-semibold text-emerald-300 hover:underline">
                        <Zap className="size-3.5" /> Disponible a {formatMXN(w.cheapest.priceCents)} ({w.cheapest.condition}) · Comprar
                      </Link>
                    ) : (
                      <span className="text-white/45">
                        Más barata hoy: {formatMXN(w.cheapest.priceCents)} ({w.cheapest.condition})
                      </span>
                    )}
                  </p>
                ) : (
                  <p className="mt-1 text-xs text-white/40">Sin copias publicadas que cumplan condición/idioma.</p>
                )}
                {w.triggerCount > 0 && <p className="mt-1 text-[10px] text-white/35">Te avisamos {w.triggerCount} vez/veces.</p>}
                <div className="mt-2 flex gap-1">
                  <button type="button" disabled={busy === w.id} onClick={() => mutate(w.id, "PATCH", { active: !w.active })} className={`${btn.ghost} px-2 py-1 text-xs`}>
                    {busy === w.id ? <Loader2 className="size-3.5 animate-spin" /> : w.active ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
                    {w.active ? "Pausar" : "Activar"}
                  </button>
                  <button type="button" disabled={busy === w.id} onClick={() => mutate(w.id, "DELETE")} className={`${btn.ghost} px-2 py-1 text-xs text-rose-200`}>
                    <Trash2 className="size-3.5" /> Eliminar
                  </button>
                </div>
              </div>
            </Panel>
          ))}
        </div>
      )}
    </div>
  );
}
