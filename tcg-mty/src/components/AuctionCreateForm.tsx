"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Gavel, Loader2 } from "lucide-react";
import { formatMXN } from "@/lib/config";
import { Panel, btn, input } from "@/components/ui";

type InventoryListing = {
  id: string;
  name: string;
  setCode: string;
  imageUrl: string;
  condition: string;
  finish: string;
  language: string;
  quantity: number;
  priceCents: number;
  preferredStoreId: string;
};

const DURATIONS = [
  { minutes: 30, label: "30 min" },
  { minutes: 60, label: "1 h" },
  { minutes: 180, label: "3 h" },
  { minutes: 720, label: "12 h" },
  { minutes: 1440, label: "1 día" },
  { minutes: 4320, label: "3 días" },
  { minutes: 10080, label: "7 días" },
];

const toCents = (v: string) => Math.round(Number(v) * 100);

export function AuctionCreateForm({ listings, stores, forcedStoreId }: { listings: InventoryListing[]; stores: { id: string; name: string; zone: string }[]; forcedStoreId: string | null }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Record<string, number>>({});
  const [query, setQuery] = useState("");
  const [start, setStart] = useState("");
  const [increment, setIncrement] = useState("10");
  const [buyout, setBuyout] = useState("");
  const [duration, setDuration] = useState(1440);
  const [startsAt, setStartsAt] = useState("");
  const [storeId, setStoreId] = useState(forcedStoreId ?? stores[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const visible = useMemo(() => listings.filter((l) => l.name.toLowerCase().includes(query.trim().toLowerCase())), [listings, query]);
  const chosen = listings.filter((l) => selected[l.id]);
  const listTotal = chosen.reduce((s, l) => s + l.priceCents * selected[l.id], 0);

  function toggle(l: InventoryListing) {
    const adding = !selected[l.id];
    if (adding && !forcedStoreId && chosen.length === 0) setStoreId(l.preferredStoreId);
    setSelected((prev) => {
      const next = { ...prev };
      if (next[l.id]) delete next[l.id];
      else next[l.id] = 1;
      return next;
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/auctions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title || undefined,
          description: description || undefined,
          items: chosen.map((l) => ({ listingId: l.id, quantity: selected[l.id] })),
          startPriceCents: toCents(start),
          minIncrementCents: toCents(increment),
          buyoutPriceCents: buyout ? toCents(buyout) : null,
          durationMinutes: duration,
          storeId,
          startsAt: startsAt ? new Date(startsAt).toISOString() : null,
        }),
      });
      const data = (await res.json()) as { error?: string; auction?: { id: string } };
      if (!res.ok || !data.auction) throw new Error(data.error ?? "No se pudo crear la subasta.");
      router.push(`/subastas/${data.auction.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <Panel className="min-w-0 p-4">
        <div className="mb-3 flex items-center justify-between gap-3">
          <p className="text-xs font-semibold tracking-wider text-white/40 uppercase">Inventario activo ({listings.length})</p>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar…" className={`${input} w-48 py-1.5 text-xs`} />
        </div>
        {listings.length === 0 ? (
          <p className="text-sm text-white/45">No tienes cartas activas disponibles. Publica primero en el marketplace.</p>
        ) : (
          <ul className="max-h-[540px] divide-y divide-line overflow-y-auto">
            {visible.map((l) => (
              <li key={l.id} className="flex items-center gap-3 py-2">
                <input type="checkbox" checked={Boolean(selected[l.id])} onChange={() => toggle(l)} className="size-4 accent-[var(--color-gold)]" aria-label={`Incluir ${l.name}`} />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={l.imageUrl} alt="" className="h-12 w-9 rounded object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{l.name}</p>
                  <p className="text-[11px] text-white/45">
                    {l.setCode.toUpperCase()} · {l.condition} · {l.language} · {l.finish === "FOIL" ? "Foil" : "Normal"} · {formatMXN(l.priceCents)} · {l.quantity} disp.
                  </p>
                </div>
                {selected[l.id] && l.quantity > 1 && (
                  <input
                    type="number"
                    min={1}
                    max={l.quantity}
                    value={selected[l.id]}
                    onChange={(e) => setSelected((p) => ({ ...p, [l.id]: Math.max(1, Math.min(l.quantity, Number(e.target.value) || 1)) }))}
                    className={`${input} w-16 py-1 text-xs`}
                    aria-label="Cantidad"
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel className="space-y-3 p-4">
        <p className="text-xs font-semibold tracking-wider text-white/40 uppercase">Configuración</p>
        <p className="text-sm text-white/60">
          {chosen.length === 0 ? "Selecciona cartas del inventario." : `${chosen.reduce((s, l) => s + selected[l.id], 0)} piezas · valor de lista ${formatMXN(listTotal)}`}
        </p>
        <label className="block text-xs text-white/55">
          Título (opcional)
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} className={`${input} mt-1`} placeholder="Se genera con los nombres de las cartas" />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-xs text-white/55">
            Precio inicial ($)
            <input type="number" min={10} step="1" required value={start} onChange={(e) => setStart(e.target.value)} className={`${input} mt-1`} />
          </label>
          <label className="block text-xs text-white/55">
            Incremento mín. ($)
            <input type="number" min={5} step="1" required value={increment} onChange={(e) => setIncrement(e.target.value)} className={`${input} mt-1`} />
          </label>
        </div>
        <label className="block text-xs text-white/55">
          Compra Inmediata ($, opcional)
          <input type="number" min={0} step="1" value={buyout} onChange={(e) => setBuyout(e.target.value)} className={`${input} mt-1`} />
        </label>
        <div className="text-xs text-white/55">
          Duración
          <div className="mt-1 flex flex-wrap gap-1.5">
            {DURATIONS.map((d) => (
              <button
                key={d.minutes}
                type="button"
                onClick={() => setDuration(d.minutes)}
                className={`rounded-full border px-2.5 py-1 font-semibold ${duration === d.minutes ? "border-gold/60 bg-gold/15 text-gold" : "border-line text-white/60"}`}
              >
                {d.label}
              </button>
            ))}
          </div>
        </div>
        <label className="block text-xs text-white/55">
          Inicio programado (opcional)
          <input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} className={`${input} mt-1`} />
        </label>
        <label className="block text-xs text-white/55">
          Tienda de entrega
          <select value={storeId} onChange={(e) => setStoreId(e.target.value)} disabled={Boolean(forcedStoreId)} className={`${input} mt-1`}>
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {s.zone}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs text-white/55">
          Descripción (opcional)
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} rows={3} className={`${input} mt-1`} />
        </label>
        {error && <p className="text-sm text-rose-300">{error}</p>}
        <button type="submit" disabled={busy || chosen.length === 0} className={`${btn.primary} w-full`}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Gavel className="size-4" />} Publicar subasta
        </button>
        <p className="text-[11px] text-white/40">Anti-sniping: pujas en los últimos 2 min extienden el cierre +2 min. El ganador paga en 24 h con Escrow; la comisión de plataforma se descuenta al liberar el pago.</p>
      </Panel>
    </form>
  );
}
