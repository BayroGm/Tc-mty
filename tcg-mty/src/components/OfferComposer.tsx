"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { HandCoins, Loader2 } from "lucide-react";
import { submitOffer } from "@/lib/offer-actions";
import { formatMXN } from "@/lib/config";
import { CardImage } from "@/components/CardImage";
import { Panel, btn, input } from "@/components/ui";

type Option = { id: string; name: string; setCode: string; imageUrl: string; condition: string; finish: string; priceCents: number; available: number };

export function OfferComposer({ primary, others, sellerName }: { primary: Option; others: Option[]; sellerName: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [qty, setQty] = useState<Record<string, number>>({ [primary.id]: 1 });
  const [amount, setAmount] = useState(String(Math.round((primary.priceCents * 0.85) / 100)));
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const all = useMemo(() => [primary, ...others], [primary, others]);
  const listTotal = all.reduce((s, o) => s + o.priceCents * (qty[o.id] ?? 0), 0);
  const amountCents = Math.round((Number(amount) || 0) * 100);
  const pct = listTotal ? Math.round((amountCents / listTotal) * 100) : 0;

  function toggle(o: Option) {
    setQty((cur) => {
      const next = { ...cur };
      if (next[o.id]) delete next[o.id];
      else next[o.id] = 1;
      return next;
    });
  }

  function send() {
    setError(null);
    startTransition(async () => {
      const res = await submitOffer({
        items: Object.entries(qty).map(([listingId, quantity]) => ({ listingId, quantity })),
        amountPesos: Number(amount),
        message,
      });
      if (!res.ok) setError(res.message);
      else if (res.redirectUrl) router.push(res.redirectUrl);
    });
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`${btn.secondary} mt-3 w-full`}>
        <HandCoins className="size-4" /> Hacer oferta a {sellerName}
      </button>
    );
  }

  return (
    <Panel className="mt-3 p-4">
      <p className="mb-1 flex items-center gap-1.5 text-sm font-semibold">
        <HandCoins className="size-4 text-gold" /> Oferta a {sellerName}
      </p>
      <p className="mb-3 text-xs text-white/50">Puedes agrupar varias publicaciones de este vendedor. Tiene 24 h para aceptar, rechazar o contraofertar.</p>
      <ul className="max-h-64 space-y-1.5 overflow-y-auto">
        {all.map((o) => {
          const selected = Boolean(qty[o.id]);
          return (
            <li key={o.id} className={`flex items-center gap-2.5 rounded-xl border p-2 ${selected ? "border-gold/50 bg-gold/[0.06]" : "border-line"}`}>
              <input type="checkbox" checked={selected} disabled={o.id === primary.id} onChange={() => toggle(o)} className="size-4 accent-amber-400" aria-label={`Incluir ${o.name}`} />
              <CardImage src={o.imageUrl} alt={o.name} className="w-8 shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-medium">{o.name}</span>
                <span className="block text-[10px] text-white/45">
                  {o.setCode} · {o.condition} · {o.finish === "FOIL" ? "Foil" : "Normal"} · {formatMXN(o.priceCents)}
                </span>
              </span>
              {selected && o.available > 1 && (
                <select value={qty[o.id]} onChange={(e) => setQty((cur) => ({ ...cur, [o.id]: Number(e.target.value) }))} className="rounded-lg border border-line bg-panel-2 px-1.5 py-0.5 text-xs">
                  {Array.from({ length: Math.min(o.available, 20) }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              )}
            </li>
          );
        })}
      </ul>
      <div className="mt-3 flex items-end gap-3">
        <label className="block flex-1">
          <span className="mb-1 block text-[11px] text-white/50">Tu oferta (MXN)</span>
          <input type="number" min={10} step="1" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${input} tabular-nums`} />
        </label>
        <div className="pb-2 text-right text-xs text-white/55">
          Lista {formatMXN(listTotal)}
          <span className={`block font-semibold ${pct >= 100 ? "text-rose-300" : "text-emerald-300"}`}>{pct}% del precio</span>
        </div>
      </div>
      <input value={message} onChange={(e) => setMessage(e.target.value)} maxLength={280} placeholder="Mensaje para el vendedor (opcional)" className={`${input} mt-2`} />
      {error && <p className="mt-2 text-sm text-rose-300">{error}</p>}
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={send} disabled={pending || amountCents <= 0 || amountCents >= listTotal} className={`${btn.primary} flex-1`}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : <HandCoins className="size-4" />}
          Enviar oferta de {formatMXN(amountCents)}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={btn.ghost}>
          Cancelar
        </button>
      </div>
    </Panel>
  );
}
