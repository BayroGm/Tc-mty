"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeftRight, Check, Loader2, Minus, Plus, Scale, Search, Send } from "lucide-react";
import { formatMXN } from "@/lib/config";
import { apiRequest } from "@/lib/api-client";
import { CardImage } from "@/components/CardImage";
import { ConditionBadge, FinishBadge, LanguageBadge } from "@/components/CardBadges";
import { Panel, btn, input } from "@/components/ui";

export type TradeListingOption = {
  id: string;
  name: string;
  setCode: string;
  imageUrl: string;
  game: string;
  condition: string;
  finish: string;
  language: string;
  priceCents: number;
  available: number;
};

type Selection = Record<string, number>;
type CashMode = "NONE" | "I_PAY" | "THEY_PAY";

const SLIDER_MAX_CENTS = 2_000_000;

export function TradeBuilder({
  mode,
  tradeId,
  revision,
  mySide,
  counterparty,
  myListings,
  theirListings,
  initialMine = {},
  initialTheirs = {},
  initialMyPayCents = 0,
  stores,
  initialStoreId,
  feeCents,
  balanceCents,
  maxCashCents,
  onCancel,
}: {
  mode: "propose" | "counter";
  tradeId?: string;
  revision?: number;
  mySide?: "INITIATOR" | "COUNTERPARTY";
  counterparty: { id: string; name: string };
  myListings: TradeListingOption[];
  theirListings: TradeListingOption[];
  initialMine?: Selection;
  initialTheirs?: Selection;
  initialMyPayCents?: number;
  stores: { id: string; name: string; zone: string }[];
  initialStoreId: string;
  feeCents: number;
  balanceCents: number;
  maxCashCents: number;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const [mine, setMine] = useState<Selection>(initialMine);
  const [theirs, setTheirs] = useState<Selection>(initialTheirs);
  const [cashMode, setCashMode] = useState<CashMode>(initialMyPayCents > 0 ? "I_PAY" : initialMyPayCents < 0 ? "THEY_PAY" : "NONE");
  const [cashCents, setCashCents] = useState(Math.abs(initialMyPayCents));
  const [storeId, setStoreId] = useState(initialStoreId || stores[0]?.id || "");
  const [message, setMessage] = useState("");
  const [filterMine, setFilterMine] = useState("");
  const [filterTheirs, setFilterTheirs] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const value = (sel: Selection, list: TradeListingOption[]) => list.reduce((s, l) => s + (sel[l.id] ?? 0) * l.priceCents, 0);
  const myValue = useMemo(() => value(mine, myListings), [mine, myListings]);
  const theirValue = useMemo(() => value(theirs, theirListings), [theirs, theirListings]);
  const myPayCents = cashMode === "I_PAY" ? cashCents : cashMode === "THEY_PAY" ? -cashCents : 0;
  const myCommitted = feeCents + Math.max(myPayCents, 0);
  const diff = theirValue - myValue;
  const mineCount = Object.values(mine).reduce((s, q) => s + q, 0);
  const theirsCount = Object.values(theirs).reduce((s, q) => s + q, 0);
  const canSubmit = mineCount > 0 && theirsCount > 0 && Boolean(storeId) && cashCents <= maxCashCents && (cashMode === "NONE" || cashCents >= 100) && balanceCents >= myCommitted;

  function balance() {
    if (diff === 0) {
      setCashMode("NONE");
      setCashCents(0);
      return;
    }
    setCashMode(diff > 0 ? "I_PAY" : "THEY_PAY");
    setCashCents(Math.min(Math.abs(diff), maxCashCents));
  }

  function toggle(setter: (fn: (s: Selection) => Selection) => void, id: string, delta: number, max: number) {
    setter((s) => {
      const next = Math.max(0, Math.min(max, (s[id] ?? 0) + delta));
      const copy = { ...s };
      if (next === 0) delete copy[id];
      else copy[id] = next;
      return copy;
    });
  }

  function submit() {
    setError(null);
    const toLines = (sel: Selection) => Object.entries(sel).map(([listingId, quantity]) => ({ listingId, quantity }));
    startTransition(async () => {
      if (mode === "propose") {
        const res = await apiRequest<{ trade: { id: string } }>("/api/trades", {
          body: { counterpartyId: counterparty.id, offered: toLines(mine), requested: toLines(theirs), cashDeltaCents: myPayCents, storeId, message },
        });
        if (!res.ok) return setError(res.message);
        router.push(`/intercambios/${res.data.trade.id}`);
        return;
      }
      const iAmInitiator = mySide === "INITIATOR";
      const res = await apiRequest<{ message: string }>(`/api/trades/${tradeId}/counter`, {
        body: {
          initiatorItems: toLines(iAmInitiator ? mine : theirs),
          counterpartyItems: toLines(iAmInitiator ? theirs : mine),
          cashDeltaCents: iAmInitiator ? myPayCents : -myPayCents,
          storeId,
          message,
          expectedRevision: revision,
        },
      });
      if (!res.ok) return setError(res.message);
      onCancel?.();
      router.refresh();
    });
  }

  const seg = (active: boolean) => `flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition ${active ? "bg-white text-ink" : "text-white/60 hover:text-white"}`;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <LotColumn
          title="Lo que ofrezco"
          subtitle="Tus publicaciones activas"
          listings={myListings}
          selection={mine}
          filter={filterMine}
          onFilter={setFilterMine}
          onChange={(id, d, max) => toggle(setMine, id, d, max)}
          total={myValue}
          empty="No tienes publicaciones activas para ofrecer. Publica cartas primero."
        />
        <LotColumn
          title="Lo que pido"
          subtitle={`Publicaciones de ${counterparty.name}`}
          listings={theirListings}
          selection={theirs}
          filter={filterTheirs}
          onFilter={setFilterTheirs}
          onChange={(id, d, max) => toggle(setTheirs, id, d, max)}
          total={theirValue}
          empty="Este usuario no tiene publicaciones activas."
        />
      </div>

      <Panel className="p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold tracking-wider text-white/45 uppercase">Efectivo custodiado (MXN)</p>
          <button type="button" onClick={balance} className={btn.ghost} disabled={myValue === 0 && theirValue === 0}>
            <Scale className="size-4" /> Equilibrar por precio ({diff === 0 ? "parejo" : `${diff > 0 ? "tú pagas" : "te pagan"} ${formatMXN(Math.abs(diff))}`})
          </button>
        </div>
        <div className="mb-3 flex gap-1 rounded-xl bg-white/[0.05] p-1">
          <button type="button" onClick={() => setCashMode("NONE")} className={seg(cashMode === "NONE")}>
            Sin efectivo
          </button>
          <button type="button" onClick={() => setCashMode("I_PAY")} className={seg(cashMode === "I_PAY")}>
            Yo pago
          </button>
          <button type="button" onClick={() => setCashMode("THEY_PAY")} className={seg(cashMode === "THEY_PAY")}>
            {counterparty.name} paga
          </button>
        </div>
        {cashMode !== "NONE" && (
          <div className="grid gap-3 sm:grid-cols-[1fr_160px] sm:items-center">
            <input
              type="range"
              min={0}
              max={Math.min(SLIDER_MAX_CENTS, maxCashCents)}
              step={1000}
              value={Math.min(cashCents, SLIDER_MAX_CENTS)}
              onChange={(e) => setCashCents(Number(e.target.value))}
              className="w-full accent-[var(--color-gold)]"
              aria-label="Monto de efectivo"
            />
            <input
              type="number"
              min={1}
              step="1"
              max={maxCashCents / 100}
              value={cashCents / 100}
              onChange={(e) => setCashCents(Math.max(0, Math.round((Number(e.target.value) || 0) * 100)))}
              className={`${input} text-right font-semibold tabular-nums`}
            />
          </div>
        )}
        <p className="mt-2 text-[11px] text-white/45">
          {cashMode === "NONE"
            ? "Intercambio solo de cartas."
            : cashMode === "I_PAY"
              ? `Al aceptar se retienen ${formatMXN(cashCents)} de tu Wallet y se liberan a ${counterparty.name} cuando ambos recojan.`
              : `Al aceptar se retienen ${formatMXN(cashCents)} de la Wallet de ${counterparty.name} y se te liberan cuando ambos recojan.`}
        </p>
      </Panel>

      <Panel className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
        <label className="block">
          <span className="mb-1.5 block text-[11px] font-semibold tracking-wider text-white/45 uppercase">Tienda donde se hace el intercambio</span>
          <select value={storeId} onChange={(e) => setStoreId(e.target.value)} className={input}>
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {s.zone}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1.5 block text-[11px] font-semibold tracking-wider text-white/45 uppercase">Mensaje (opcional)</span>
          <input value={message} onChange={(e) => setMessage(e.target.value.slice(0, 300))} placeholder="Ej. ¿Te interesa por tu Rhystic?" className={input} />
        </label>
        <div className="space-y-1 rounded-xl bg-white/[0.03] p-3 text-xs sm:col-span-2">
          <div className="flex justify-between">
            <span className="text-white/55">Valor de lo que ofreces</span>
            <span className="tabular-nums">{formatMXN(myValue)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-white/55">Valor de lo que pides</span>
            <span className="tabular-nums">{formatMXN(theirValue)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-white/55">Comisión fija por intercambio (cada usuario)</span>
            <span className="tabular-nums">{formatMXN(feeCents)}</span>
          </div>
          <div className="flex justify-between border-t border-line pt-1 font-semibold">
            <span>Se retendrá de tu Wallet al aceptar</span>
            <span className={`tabular-nums ${balanceCents < myCommitted ? "text-rose-300" : ""}`}>{formatMXN(myCommitted)}</span>
          </div>
          <p className="text-white/40">Saldo disponible: {formatMXN(balanceCents)}</p>
          {balanceCents < myCommitted && <p className="text-rose-300">Saldo insuficiente para sostener esta propuesta. Recarga tu Wallet.</p>}
        </div>
      </Panel>

      {error && <p className="rounded-lg bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {onCancel && (
          <button type="button" onClick={onCancel} className={btn.secondary}>
            Descartar
          </button>
        )}
        <button type="button" onClick={submit} disabled={!canSubmit || pending} className={btn.primary}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : mode === "propose" ? <Send className="size-4" /> : <ArrowLeftRight className="size-4" />}
          {mode === "propose" ? `Proponer ${mineCount} × ${theirsCount}` : "Enviar contraoferta"}
        </button>
      </div>
    </div>
  );
}

function LotColumn({
  title,
  subtitle,
  listings,
  selection,
  filter,
  onFilter,
  onChange,
  total,
  empty,
}: {
  title: string;
  subtitle: string;
  listings: TradeListingOption[];
  selection: Selection;
  filter: string;
  onFilter: (v: string) => void;
  onChange: (id: string, delta: number, max: number) => void;
  total: number;
  empty: string;
}) {
  const f = filter.trim().toLowerCase();
  const visible = listings.filter((l) => !f || l.name.toLowerCase().includes(f) || l.setCode.toLowerCase().includes(f));
  const selected = listings.filter((l) => selection[l.id]);
  return (
    <Panel className="flex min-h-[360px] flex-col p-4">
      <div className="mb-3 flex items-end justify-between gap-2">
        <div>
          <p className="font-semibold">{title}</p>
          <p className="text-[11px] text-white/45">{subtitle}</p>
        </div>
        <p className="text-right text-xs text-white/55">
          {selected.length} seleccionada(s)
          <br />
          <b className="text-sm text-white tabular-nums">{formatMXN(total)}</b>
        </p>
      </div>
      {listings.length > 6 && (
        <div className="relative mb-2">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-white/35" />
          <input value={filter} onChange={(e) => onFilter(e.target.value)} placeholder="Filtrar…" className={`${input} py-2 pl-9 text-xs`} />
        </div>
      )}
      {listings.length === 0 ? (
        <p className="m-auto max-w-[240px] text-center text-sm text-white/45">{empty}</p>
      ) : (
        <ul className="max-h-[420px] space-y-1.5 overflow-y-auto pr-1">
          {visible.map((l) => {
            const q = selection[l.id] ?? 0;
            return (
              <li key={l.id} className={`flex items-center gap-2.5 rounded-xl border p-2 transition ${q ? "border-gold/50 bg-gold/[0.07]" : "border-line bg-white/[0.02]"}`}>
                <button type="button" onClick={() => onChange(l.id, q ? -q : 1, l.available)} className="w-10 shrink-0" aria-label={q ? `Quitar ${l.name}` : `Agregar ${l.name}`}>
                  <CardImage src={l.imageUrl} alt={l.name} foil={l.finish === "FOIL"} />
                </button>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{l.name}</p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1">
                    <span className="text-[10px] text-white/40">{l.setCode}</span>
                    <ConditionBadge condition={l.condition} />
                    <FinishBadge finish={l.finish} game={l.game} />
                    <LanguageBadge language={l.language} />
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-xs tabular-nums">{formatMXN(l.priceCents)}</p>
                  {l.available > 1 && q > 0 ? (
                    <div className="mt-1 flex items-center gap-1">
                      <button type="button" onClick={() => onChange(l.id, -1, l.available)} className="grid size-6 place-items-center rounded-md bg-white/10" aria-label="Menos">
                        <Minus className="size-3" />
                      </button>
                      <span className="w-5 text-center text-xs tabular-nums">{q}</span>
                      <button type="button" onClick={() => onChange(l.id, 1, l.available)} className="grid size-6 place-items-center rounded-md bg-white/10" aria-label="Más">
                        <Plus className="size-3" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onChange(l.id, q ? -q : 1, l.available)}
                      className={`mt-1 grid size-6 place-items-center rounded-md ${q ? "bg-gold text-ink" : "bg-white/10"}`}
                      aria-label={q ? "Quitar" : "Agregar"}
                    >
                      {q ? <Check className="size-3.5" /> : <Plus className="size-3.5" />}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
