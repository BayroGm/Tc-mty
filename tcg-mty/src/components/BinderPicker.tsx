"use client";

import { useMemo, useState, useTransition } from "react";
import { Check, Loader2, Lock, QrCode } from "lucide-react";
import { createQrCheckout } from "@/lib/actions";
import { feeFor, formatBps, formatMXN } from "@/lib/config";
import { CardImage } from "@/components/CardImage";
import { ConditionBadge, FinishBadge, GameBadge, LanguageBadge } from "@/components/CardBadges";
import { btn } from "@/components/ui";

type Item = {
  id: string;
  game: string;
  cardName: string;
  imageUrl: string;
  condition: string;
  finish: string;
  language: string;
  priceCents: number;
  quantity: number;
  lockedCode: string | null;
};

export function BinderPicker({ listings, feeBps }: { listings: Item[]; feeBps: number }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const chosen = useMemo(() => listings.filter((l) => selected.includes(l.id)), [listings, selected]);
  const subtotal = chosen.reduce((s, l) => s + l.priceCents, 0);
  const fee = chosen.reduce((s, l) => s + feeFor(l.priceCents, feeBps), 0);

  function toggle(item: Item) {
    if (item.lockedCode) return;
    setSelected((cur) => (cur.includes(item.id) ? cur.filter((x) => x !== item.id) : [...cur, item.id]));
  }

  function generate() {
    setError(null);
    startTransition(async () => {
      const res = await createQrCheckout(selected);
      if (res && !res.ok) setError(res.message);
    });
  }

  return (
    <>
      <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
        {listings.map((l) => {
          const on = selected.includes(l.id);
          return (
            <button
              key={l.id}
              type="button"
              onClick={() => toggle(l)}
              disabled={Boolean(l.lockedCode)}
              className={`relative rounded-xl p-1.5 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${on ? "bg-gold/15 ring-2 ring-gold" : "bg-panel ring-1 ring-line hover:bg-panel-2"}`}
            >
              <CardImage src={l.imageUrl} alt={l.cardName} foil={l.finish === "FOIL"} />
              <span className={`absolute top-3 right-3 z-10 grid size-6 place-items-center rounded-full border-2 ${on ? "border-gold bg-gold text-ink" : "border-white/60 bg-ink/60"}`}>
                {l.lockedCode ? <Lock className="size-3" /> : on && <Check className="size-3.5" strokeWidth={3} />}
              </span>
              <p className="mt-1.5 truncate px-0.5 text-xs font-semibold">{l.cardName}</p>
              <div className="mt-1 flex flex-wrap gap-0.5 px-0.5">
                <GameBadge game={l.game} />
                <ConditionBadge condition={l.condition} />
                {l.finish === "FOIL" && <FinishBadge finish={l.finish} game={l.game} />}
                <LanguageBadge language={l.language} />
              </div>
              <p className="mt-1 px-0.5 pb-0.5 text-sm font-bold tabular-nums">{formatMXN(l.priceCents)}</p>
              {l.lockedCode && <p className="px-0.5 text-[10px] text-gold">Apartada en {l.lockedCode}</p>}
            </button>
          );
        })}
      </div>

      <div className="h-24" />
      <div className="fixed inset-x-0 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-30 px-4 lg:bottom-6 lg:left-60">
        <div className="mx-auto flex max-w-2xl items-center gap-3 rounded-2xl border border-line bg-panel-2/95 p-3 shadow-2xl shadow-black/60 backdrop-blur-xl">
          <div className="min-w-0 flex-1 pl-1">
            <p className="text-xs text-white/50">
              {selected.length} {selected.length === 1 ? "carta" : "cartas"} · comisión {formatBps(feeBps)}: {formatMXN(fee)}
            </p>
            <p className="text-lg font-bold tabular-nums">
              {formatMXN(subtotal)} <span className="text-xs font-normal text-white/45">recibes {formatMXN(subtotal - fee)}</span>
            </p>
            {error && <p className="text-xs text-rose-300">{error}</p>}
          </div>
          <button type="button" onClick={generate} disabled={!selected.length || pending} className={btn.primary}>
            {pending ? <Loader2 className="size-4 animate-spin" /> : <QrCode className="size-4" />}
            Generar QR
          </button>
        </div>
      </div>
    </>
  );
}
