"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { CheckCircle2, Coins, KeyRound, Loader2, PackageCheck, XCircle } from "lucide-react";
import { deliverTradeLot, lookupTradeCode, receiveTradeLot, refuseTradeLot } from "@/lib/counter-actions";
import { formatMXN } from "@/lib/config";
import { CardImage } from "@/components/CardImage";
import { ConditionBadge, FinishBadge, LanguageBadge, StatusBadge } from "@/components/CardBadges";
import { CounterCodeInput } from "@/components/CounterCodeInput";
import { Panel, btn, input } from "@/components/ui";

type Lookup = Awaited<ReturnType<typeof lookupTradeCode>>;
type Found = Extract<Lookup, { ok: true }>;
type Party = Found["trade"]["initiator"];

export function TradeCounter({ initialCode }: { initialCode: string }) {
  const [code, setCode] = useState(initialCode);
  const [found, setFound] = useState<Found | null>(null);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [reason, setReason] = useState("");
  const [pin, setPin] = useState("");
  const [pending, startTransition] = useTransition();

  const lookup = useCallback((value: string) => {
    if (!value.trim()) return;
    setFeedback(null);
    setChecked({});
    setPin("");
    startTransition(async () => {
      const res = await lookupTradeCode(value);
      if (!res.ok) {
        setFound(null);
        setFeedback({ ok: false, message: res.message });
      } else setFound(res);
    });
  }, []);

  useEffect(() => {
    if (!initialCode) return;
    const id = setTimeout(() => lookup(initialCode), 0);
    return () => clearTimeout(id);
  }, [initialCode, lookup]);

  function act(fn: () => Promise<{ ok: boolean; message: string }>) {
    startTransition(async () => {
      const res = await fn();
      setFeedback(res);
      if (res.ok && found) {
        const again = await lookupTradeCode(code);
        if (again.ok) setFound(again);
        setChecked({});
        setPin("");
      }
    });
  }

  const t = found?.trade;
  const side = found?.side ?? null;
  const party = t && side ? (side === "INITIATOR" ? t.initiator : t.counterparty) : null;
  const otherParty = t && side ? (side === "INITIATOR" ? t.counterparty : t.initiator) : null;
  const depositLot = party?.lot ?? [];
  const allChecked = depositLot.length > 0 && depositLot.every((i) => checked[i.id]);
  const handOver = t && side ? (t.status === "FAILED" ? party : otherParty) : null;

  return (
    <div className="space-y-4">
      <CounterCodeInput code={code} onCode={setCode} onSubmit={lookup} pending={pending && !found} placeholder="TDP-XXXXXX o TRT-XXXXXX" />
      {feedback && (
        <div className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-sm ${feedback.ok ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-100" : "border-rose-400/30 bg-rose-500/10 text-rose-100"}`}>
          {feedback.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" /> : <XCircle className="mt-0.5 size-4 shrink-0" />}
          {feedback.message}
        </div>
      )}
      {t && found && (
        <Panel className="p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <StatusBadge status={t.status} />
              <span className="font-mono text-xs text-white/45">{t.code}</span>
            </div>
            {t.cashDeltaCents !== 0 && (
              <span className="flex items-center gap-1 text-xs text-white/60">
                <Coins className="size-3.5 text-gold" /> {formatMXN(Math.abs(t.cashDeltaCents))} en custodia (no se maneja efectivo en mostrador)
              </span>
            )}
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <LotCard title={`Lote de ${t.initiator.name}`} party={t.initiator} active={side === "INITIATOR"} />
            <LotCard title={`Lote de ${t.counterparty.name}`} party={t.counterparty} active={side === "COUNTERPARTY"} />
          </div>

          {found.kind === "DEPOSIT" && party && t.status === "AWAITING_DEPOSITS" && !party.deposited && (
            <div className="mt-5 space-y-3 border-t border-line pt-4">
              <p className="text-sm text-white/65">Verifica cada carta del lote de {party.name} (nombre, edición, condición, idioma y acabado):</p>
              <ul className="space-y-1.5">
                {depositLot.map((i) => (
                  <li key={i.id}>
                    <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-line px-3 py-2 hover:bg-white/[0.03]">
                      <input type="checkbox" checked={Boolean(checked[i.id])} onChange={(e) => setChecked((c) => ({ ...c, [i.id]: e.target.checked }))} className="size-4 accent-[var(--color-gold)]" />
                      <span className="flex-1 text-sm">
                        {i.quantity > 1 ? `${i.quantity}× ` : ""}
                        {i.cardName} <span className="text-white/40">({i.setCode} #{i.collectorNumber})</span>
                      </span>
                      <ConditionBadge condition={i.condition} />
                      <LanguageBadge language={i.language} />
                      <FinishBadge finish={i.finish} game={i.game} />
                    </label>
                  </li>
                ))}
              </ul>
              <button type="button" disabled={pending || !allChecked} onClick={() => act(() => receiveTradeLot(t.id, side!))} className={`${btn.primary} w-full py-3`}>
                {pending ? <Loader2 className="size-4 animate-spin" /> : <PackageCheck className="size-4" />} Validar y recibir lote
              </button>
              <div className="flex gap-2">
                <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Motivo del rechazo (se avisa al usuario)" className={`${input} text-xs`} />
                <button type="button" disabled={pending} onClick={() => act(() => refuseTradeLot(t.id, side!, reason))} className={btn.secondary}>
                  <XCircle className="size-4" /> Rechazar
                </button>
              </div>
            </div>
          )}
          {found.kind === "DEPOSIT" && party?.deposited && t.status === "AWAITING_DEPOSITS" && <p className="mt-4 text-sm text-sky-200">Este lote ya está en custodia. Falta el lote de {otherParty?.name}.</p>}
          {found.kind === "DEPOSIT" && t.status !== "AWAITING_DEPOSITS" && <p className="mt-4 text-sm text-white/55">Los depósitos de este intercambio ya cerraron. Para entregar, escanea el código de retiro (TRT-…).</p>}

          {found.kind === "PICKUP" && party && handOver && (
            <div className="mt-5 border-t border-line pt-4">
              {party.pickedUp ? (
                <p className="text-sm text-emerald-200">{party.name} ya recogió su lote.</p>
              ) : t.status === "READY_FOR_SWAP" || t.status === "COMPLETED" || t.status === "FAILED" ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    act(() => deliverTradeLot(t.id, side!, pin));
                  }}
                >
                  <p className="mb-2 text-sm text-white/65">
                    Entrega a <b>{party.name}</b> el lote de <b>{handOver.name}</b>
                    {t.status === "FAILED" ? " (devolución de sus propias cartas)" : ""}. Pide su PIN:
                  </p>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <KeyRound className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-white/35" />
                      <input value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" placeholder="••••" className={`${input} pl-10 font-mono text-lg tracking-[0.5em]`} />
                    </div>
                    <button type="submit" disabled={pending || pin.length !== 4} className={btn.primary}>
                      {pending ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />} Entregar lote
                    </button>
                  </div>
                </form>
              ) : (
                <p className="text-sm text-amber-200">Aún no se validan ambos lotes; no entregues nada.</p>
              )}
            </div>
          )}
          {found.kind === "OVERVIEW" && <p className="mt-4 text-sm text-white/55">Escanea el código de depósito (TDP-…) o de retiro (TRT-…) del usuario que está en mostrador.</p>}
        </Panel>
      )}
    </div>
  );
}

function LotCard({ title, party, active }: { title: string; party: Party; active: boolean }) {
  return (
    <div className={`rounded-xl border p-3 ${active ? "border-gold/50 bg-gold/[0.05]" : "border-line"}`}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-sm font-semibold">{title}</p>
        <span className="flex gap-1 text-[10px] font-bold">
          <span className={`rounded px-1.5 py-0.5 ${party.deposited ? "bg-emerald-400/15 text-emerald-300" : "bg-white/5 text-white/40"}`}>{party.deposited ? "DEPOSITADO" : "SIN DEPOSITAR"}</span>
          {party.pickedUp && <span className="rounded bg-sky-400/15 px-1.5 py-0.5 text-sky-300">RECOGIÓ</span>}
        </span>
      </div>
      <ul className="space-y-1.5">
        {party.lot.map((i) => (
          <li key={i.id} className="flex items-center gap-2">
            <CardImage src={i.imageUrl} alt={i.cardName} foil={i.finish === "FOIL"} className="w-8 shrink-0" />
            <span className="min-w-0 flex-1 truncate text-xs">
              {i.quantity > 1 ? `${i.quantity}× ` : ""}
              {i.cardName}
            </span>
            <ConditionBadge condition={i.condition} />
          </li>
        ))}
      </ul>
    </div>
  );
}
