"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { CheckCircle2, KeyRound, Loader2, PackageCheck, ShieldAlert, XCircle } from "lucide-react";
import { deliverBounty, lookupBountyCode, receiveBounty, refuseBounty } from "@/lib/counter-actions";
import { CONDITIONS, CONDITION_LABEL, LANGUAGES, LANGUAGE_LABEL, formatMXN, meetsCondition } from "@/lib/config";
import { CardImage } from "@/components/CardImage";
import { ConditionBadge, GameBadge, StatusBadge } from "@/components/CardBadges";
import { CounterCodeInput } from "@/components/CounterCodeInput";
import { Panel, btn, input } from "@/components/ui";

type Lookup = Awaited<ReturnType<typeof lookupBountyCode>>;
type Found = Extract<Lookup, { ok: true }>;

export function BountyCounter({ initialCode }: { initialCode: string }) {
  const [code, setCode] = useState(initialCode);
  const [found, setFound] = useState<Found | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const [condition, setCondition] = useState("NM");
  const [language, setLanguage] = useState("EN");
  const [finish, setFinish] = useState("NORMAL");
  const [reason, setReason] = useState("");
  const [pin, setPin] = useState("");

  const lookup = useCallback((value: string) => {
    if (!value.trim()) return;
    setFeedback(null);
    setPin("");
    setReason("");
    startTransition(async () => {
      const res = await lookupBountyCode(value);
      if (!res.ok) {
        setFound(null);
        setFeedback({ ok: false, message: res.message });
        return;
      }
      setFound(res);
      setCondition(res.bounty.minCondition);
      setLanguage(res.bounty.language ?? "EN");
      setFinish(res.bounty.finish ?? "NORMAL");
    });
  }, []);

  useEffect(() => {
    if (!initialCode) return;
    const id = setTimeout(() => lookup(initialCode), 0);
    return () => clearTimeout(id);
  }, [initialCode, lookup]);

  const b = found?.bounty;
  const meets = b ? meetsCondition(condition, b.minCondition) && (!b.language || b.language === language) && (!b.finish || b.finish === finish) : false;
  const awaitingDeposit = b?.status === "CLAIMED";
  const awaitingPickup = b && !b.pickedUp && (b.status === "READY_FOR_PICKUP" || (b.status === "COMPLETED" && b.releaseReason === "AUTO_EXPIRY"));

  function act(fn: () => Promise<{ ok: boolean; message: string }>, onOk: () => void) {
    startTransition(async () => {
      const res = await fn();
      setFeedback(res);
      if (res.ok) onOk();
    });
  }

  const chip = (active: boolean) => `rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${active ? "border-gold/60 bg-gold/15 text-gold" : "border-line text-white/60 hover:text-white"}`;

  return (
    <div className="space-y-4">
      <CounterCodeInput code={code} onCode={setCode} onSubmit={lookup} pending={pending && !found} placeholder="BDP-XXXXXX o BRT-XXXXXX" />
      {feedback && (
        <div className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-sm ${feedback.ok ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-100" : "border-rose-400/30 bg-rose-500/10 text-rose-100"}`}>
          {feedback.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" /> : <XCircle className="mt-0.5 size-4 shrink-0" />}
          {feedback.message}
        </div>
      )}
      {b && found && (
        <Panel className="p-4 sm:p-5">
          <div className="flex gap-4">
            <CardImage src={b.imageUrl} alt={b.cardName} foil={b.finish === "FOIL"} className="w-24 shrink-0 sm:w-28" />
            <div className="min-w-0 flex-1">
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <StatusBadge status={b.status} />
                <span className="font-mono text-xs text-white/45">{b.code}</span>
                <GameBadge game={b.game} />
              </div>
              <p className="text-lg font-bold">{b.cardName}</p>
              <p className="text-xs text-white/45">
                {b.setName} · {b.setCode} #{b.collectorNumber}
              </p>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                <dt className="text-white/45">Requisito</dt>
                <dd className="text-right font-medium">
                  {b.minCondition}+{b.language ? ` · ${LANGUAGE_LABEL[b.language]}` : " · cualquier idioma"}
                  {b.finish ? ` · ${b.finish === "FOIL" ? "Foil" : "Normal"}` : ""}
                </dd>
                <dt className="text-white/45">Cazador</dt>
                <dd className="text-right font-medium">{b.hunterName ?? "—"}</dd>
                <dt className="text-white/45">Solicitante</dt>
                <dd className="text-right font-medium">{b.requesterName}</dd>
                <dt className="text-white/45">Recompensa en Escrow</dt>
                <dd className="text-right font-medium tabular-nums">{formatMXN(b.rewardCents)}</dd>
                <dt className="text-white/45">Se libera al cazador</dt>
                <dd className="text-right font-medium tabular-nums text-emerald-300">{formatMXN(b.rewardCents - b.feeCents)}</dd>
              </dl>
            </div>
          </div>

          {awaitingDeposit && found.kind === "DEPOSIT" && (
            <div className="mt-5 space-y-3 border-t border-line pt-4">
              <p className="text-sm text-white/65">Inspecciona la carta y registra su estado real:</p>
              <div className="flex flex-wrap gap-1.5">
                {CONDITIONS.map((c) => (
                  <button key={c} type="button" onClick={() => setCondition(c)} className={chip(condition === c)} title={CONDITION_LABEL[c]}>
                    {c}
                  </button>
                ))}
                <span className="mx-1 w-px bg-line" />
                {LANGUAGES.map((l) => (
                  <button key={l} type="button" onClick={() => setLanguage(l)} className={chip(language === l)}>
                    {l}
                  </button>
                ))}
                <span className="mx-1 w-px bg-line" />
                {(["NORMAL", "FOIL"] as const).map((f) => (
                  <button key={f} type="button" onClick={() => setFinish(f)} className={chip(finish === f)}>
                    {f === "FOIL" ? "Foil" : "Normal"}
                  </button>
                ))}
              </div>
              <p className={`flex items-center gap-1.5 text-sm ${meets ? "text-emerald-300" : "text-rose-300"}`}>
                {meets ? <CheckCircle2 className="size-4" /> : <ShieldAlert className="size-4" />}
                {meets ? (
                  <>
                    Cumple los requisitos (<ConditionBadge condition={condition} />)
                  </>
                ) : (
                  "No cumple: devuelve la carta al cazador."
                )}
              </p>
              <button
                type="button"
                disabled={pending || !meets}
                onClick={() => act(() => receiveBounty(b.id, { condition, language, finish }), () => setFound({ ...found, bounty: { ...b, status: "READY_FOR_PICKUP" } }))}
                className={`${btn.primary} w-full py-3`}
              >
                {pending ? <Loader2 className="size-4 animate-spin" /> : <PackageCheck className="size-4" />} Validar y recibir · Generar QR de retiro
              </button>
              <div className="flex gap-2">
                <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Motivo del rechazo (se avisa al cazador)" className={`${input} text-xs`} />
                <button type="button" disabled={pending} onClick={() => act(() => refuseBounty(b.id, reason), () => setReason(""))} className={btn.secondary}>
                  <XCircle className="size-4" /> Rechazar
                </button>
              </div>
            </div>
          )}
          {awaitingDeposit && found.kind === "PICKUP" && <p className="mt-4 text-sm text-amber-200">El cazador aún no deposita la carta.</p>}

          {awaitingPickup &&
            (found.kind === "DEPOSIT" ? (
              <p className="mt-5 border-t border-line pt-4 text-sm text-sky-200">Carta ya recibida. Espera al solicitante con su QR de retiro (BRT-…).</p>
            ) : (
              <form
                className="mt-5 border-t border-line pt-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  act(() => deliverBounty(b.id, pin), () => setFound({ ...found, bounty: { ...b, status: "COMPLETED", pickedUp: true } }));
                }}
              >
                <label className="mb-2 block text-sm text-white/65">Pide al solicitante su PIN de 4 dígitos y entrégale la carta:</label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <KeyRound className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-white/35" />
                    <input value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" placeholder="••••" className={`${input} pl-10 font-mono text-lg tracking-[0.5em]`} />
                  </div>
                  <button type="submit" disabled={pending || pin.length !== 4} className={btn.primary}>
                    {pending ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />} Entregar
                  </button>
                </div>
                {b.status === "COMPLETED" && <p className="mt-2 text-xs text-sky-200">La recompensa ya se liberó por vencimiento; solo valida el PIN para entregar.</p>}
              </form>
            ))}
          {b.status === "COMPLETED" && b.pickedUp && <p className="mt-5 border-t border-line pt-4 text-sm text-emerald-200">Bounty completado y entregado.</p>}
          {(b.status === "OPEN" || b.status === "CANCELLED" || b.status === "EXPIRED") && (
            <p className="mt-5 border-t border-line pt-4 text-sm text-white/55">Este bounty no tiene un depósito activo. No recibas ni entregues cartas.</p>
          )}
        </Panel>
      )}
    </div>
  );
}
