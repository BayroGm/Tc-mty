"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { AlertTriangle, Check, CheckCircle2, Gavel, Loader2, Lock, ShieldAlert, X, XCircle } from "lucide-react";
import { cancelQrCheckoutAsBuyer, openQrCheckoutDispute, payQrCheckout, type CardVerification } from "@/lib/actions";
import { CONDITION_LABEL, FOIL_LABEL, LANGUAGE_LABEL, formatMXN } from "@/lib/config";
import { CardImage } from "@/components/CardImage";
import { ConditionBadge, FinishBadge, GameBadge, LanguageBadge } from "@/components/CardBadges";
import { Countdown } from "@/components/Countdown";
import { Avatar, Panel, btn, input } from "@/components/ui";

type Item = {
  id: string;
  game: string;
  cardName: string;
  setName: string;
  setCode: string;
  imageUrl: string;
  condition: string;
  finish: string;
  language: string;
  priceCents: number;
};

type CheckKey = "edition" | "language" | "finish" | "condition";
type CardState = Record<CheckKey, boolean | null> & { note: string };

const CHECKS: { key: CheckKey; label: string; expected: (i: Item) => string }[] = [
  { key: "edition", label: "Edición", expected: (i) => `${i.setName} (${i.setCode})` },
  { key: "language", label: "Idioma", expected: (i) => LANGUAGE_LABEL[i.language] ?? i.language },
  { key: "finish", label: "Acabado", expected: (i) => (i.finish === "FOIL" ? (FOIL_LABEL[i.game] ?? "Foil") : "Normal") },
  { key: "condition", label: "Condición física", expected: (i) => `${i.condition} · ${CONDITION_LABEL[i.condition] ?? ""}` },
];

const emptyState = (): CardState => ({ edition: null, language: null, finish: null, condition: null, note: "" });

export function CheckoutView(props: {
  code: string;
  status: string;
  sellerName: string;
  sellerHandle: string;
  sellerColor: string;
  buyerName: string | null;
  isSeller: boolean;
  currentUserName: string;
  balanceCents: number;
  totalCents: number;
  expiresAt: string;
  items: Item[];
}) {
  const [state, setState] = useState<Record<string, CardState>>(() => Object.fromEntries(props.items.map((i) => [i.id, emptyState()])));
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<"paid" | "cancelled" | "disputed" | null>(props.status === "PAID" ? "paid" : null);
  const [showDispute, setShowDispute] = useState(false);
  const [reason, setReason] = useState("");
  const [evidence, setEvidence] = useState("");
  const [pending, startTransition] = useTransition();
  const insufficient = props.balanceCents < props.totalCents;

  const summary = useMemo(() => {
    let missing = 0;
    let issues = 0;
    for (const item of props.items) {
      const s = state[item.id];
      for (const c of CHECKS) {
        if (s[c.key] === null) missing++;
        else if (s[c.key] === false) issues++;
      }
    }
    return { missing, issues, total: props.items.length * CHECKS.length };
  }, [state, props.items]);

  const verifications = (): CardVerification[] =>
    props.items.map((i) => ({
      itemId: i.id,
      edition: state[i.id].edition === true,
      language: state[i.id].language === true,
      finish: state[i.id].finish === true,
      condition: state[i.id].condition === true,
      note: state[i.id].note,
    }));

  function setCheck(itemId: string, key: CheckKey, value: boolean) {
    setState((cur) => ({ ...cur, [itemId]: { ...cur[itemId], [key]: cur[itemId][key] === value ? null : value } }));
  }

  function confirmAll(itemId: string) {
    setState((cur) => ({ ...cur, [itemId]: { ...cur[itemId], edition: true, language: true, finish: true, condition: true } }));
  }

  function run(action: "pay" | "cancel" | "dispute") {
    setError(null);
    startTransition(async () => {
      const checks = verifications();
      const res =
        action === "pay"
          ? await payQrCheckout(props.code, checks)
          : action === "cancel"
            ? await cancelQrCheckoutAsBuyer(props.code, checks)
            : await openQrCheckoutDispute(props.code, checks, { reason, evidenceUrls: evidence.split(/\s+/).filter(Boolean) });
      if (!res.ok) {
        setError(res.message);
        return;
      }
      setOutcome(action === "pay" ? "paid" : action === "cancel" ? "cancelled" : "disputed");
    });
  }

  if (outcome) {
    const content = {
      paid: { icon: <CheckCircle2 className="mx-auto mb-4 size-16 text-emerald-400" />, title: "Pago completado", body: `Pagaste ${formatMXN(props.totalCents)} a ${props.sellerName}. ¡Recibe tus ${props.items.length} cartas en mano!` },
      cancelled: { icon: <XCircle className="mx-auto mb-4 size-16 text-white/50" />, title: "QR cancelado", body: "No se te cobró nada. Avisamos al vendedor de las discrepancias y sus cartas se liberaron." },
      disputed: { icon: <Gavel className="mx-auto mb-4 size-16 text-amber-300" />, title: "Disputa abierta", body: `Tu pago de ${formatMXN(props.totalCents)} quedó retenido en Escrow. El equipo de TCG MTY revisará la evidencia y te notificará la resolución.` },
    }[outcome];
    return (
      <div className="mx-auto max-w-md pt-6 text-center">
        {content.icon}
        <h1 className="text-2xl font-bold">{content.title}</h1>
        <p className="mt-2 text-sm text-white/60">{content.body}</p>
        <Link href="/pedidos" className={`${btn.secondary} mt-6`}>
          Ver mis pedidos
        </Link>
      </div>
    );
  }

  if (props.status !== "OPEN") {
    return <Panel className="mx-auto max-w-md p-6 text-center text-white/60">{props.status === "EXPIRED" ? "Este QR expiró. Pide al vendedor que genere uno nuevo." : "Este QR ya no está activo."}</Panel>;
  }

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-5 flex items-center gap-3">
        <Avatar name={props.sellerName} color={props.sellerColor} size={44} />
        <div>
          <p className="text-xs font-semibold tracking-wider text-gold uppercase">Checkout en mesa · {props.code}</p>
          <h1 className="text-xl font-bold">Comprar a {props.sellerName}</h1>
          <p className="text-xs text-white/50">
            QR válido por <Countdown to={props.expiresAt} />
          </p>
        </div>
      </div>

      {props.isSeller && (
        <div className="mb-4 rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
          Estás viendo tu propio QR. El comprador debe abrir este QR desde su propia cuenta.
        </div>
      )}

      <p className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <ShieldAlert className="size-4 text-gold" /> Verificación física carta por carta
      </p>
      <p className="mb-3 text-xs text-white/50">Revisa cada carta en mano contra lo anunciado. El pago se libera al vendedor en cuanto confirmes todo.</p>

      <div className="space-y-3">
        {props.items.map((item) => {
          const s = state[item.id];
          const ok = CHECKS.every((c) => s[c.key] === true);
          const bad = CHECKS.some((c) => s[c.key] === false);
          return (
            <Panel key={item.id} className={`p-4 ${bad ? "border-rose-400/40" : ok ? "border-emerald-400/40" : ""}`}>
              <div className="flex items-start gap-3">
                <CardImage src={item.imageUrl} alt={item.cardName} foil={item.finish === "FOIL"} className="w-16 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="truncate font-semibold">{item.cardName}</p>
                    <p className="shrink-0 font-semibold tabular-nums">{formatMXN(item.priceCents)}</p>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <GameBadge game={item.game} />
                    <ConditionBadge condition={item.condition} />
                    <FinishBadge finish={item.finish} game={item.game} />
                    <LanguageBadge language={item.language} />
                  </div>
                  <button type="button" onClick={() => confirmAll(item.id)} className="mt-2 text-[11px] text-emerald-300 hover:underline">
                    Todo coincide en esta carta
                  </button>
                </div>
              </div>
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                {CHECKS.map((c) => (
                  <li key={c.key} className="rounded-xl border border-line bg-white/[0.02] p-2.5">
                    <p className="text-[11px] text-white/45">{c.label}</p>
                    <p className="truncate text-xs font-medium">{c.expected(item)}</p>
                    <div className="mt-2 flex gap-1.5">
                      <button
                        type="button"
                        aria-label={`${c.label} coincide`}
                        onClick={() => setCheck(item.id, c.key, true)}
                        className={`flex flex-1 items-center justify-center gap-1 rounded-lg py-1 text-[11px] font-semibold ${s[c.key] === true ? "bg-emerald-400 text-ink" : "bg-white/[0.05] text-white/60"}`}
                      >
                        <Check className="size-3" /> Coincide
                      </button>
                      <button
                        type="button"
                        aria-label={`${c.label} no coincide`}
                        onClick={() => setCheck(item.id, c.key, false)}
                        className={`flex flex-1 items-center justify-center gap-1 rounded-lg py-1 text-[11px] font-semibold ${s[c.key] === false ? "bg-rose-500 text-white" : "bg-white/[0.05] text-white/60"}`}
                      >
                        <X className="size-3" /> No coincide
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              {bad && (
                <input
                  value={s.note}
                  onChange={(e) => setState((cur) => ({ ...cur, [item.id]: { ...cur[item.id], note: e.target.value } }))}
                  placeholder="¿Qué encontraste? (ej. es LP con whitening, no NM)"
                  maxLength={300}
                  className={`${input} mt-3 py-2 text-xs`}
                />
              )}
            </Panel>
          );
        })}
      </div>

      <Panel className="mt-4 p-4">
        <div className="flex items-center justify-between text-sm">
          <span className="text-white/55">Tu saldo ({props.currentUserName})</span>
          <span className={`tabular-nums ${insufficient ? "text-rose-300" : ""}`}>{formatMXN(props.balanceCents)}</span>
        </div>
        <div className="mt-1 flex items-center justify-between text-lg font-bold">
          <span>Total</span>
          <span className="tabular-nums">{formatMXN(props.totalCents)}</span>
        </div>
        <p className="mt-1 text-[11px] text-white/45">
          Verificado {summary.total - summary.missing}/{summary.total}
          {summary.issues > 0 && <span className="text-rose-300"> · {summary.issues} discrepancias</span>}
        </p>
        {error && <p className="mt-3 rounded-lg bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{error}</p>}

        {summary.issues === 0 ? (
          <button type="button" onClick={() => run("pay")} disabled={summary.missing > 0 || pending || props.isSeller || insufficient} className={`${btn.primary} mt-4 w-full py-3`}>
            {pending ? <Loader2 className="size-4 animate-spin" /> : <Lock className="size-4" />}
            {insufficient ? "Saldo insuficiente" : summary.missing > 0 ? `Verifica todas las cartas (${summary.total - summary.missing}/${summary.total})` : `Todo coincide · Pagar ${formatMXN(props.totalCents)}`}
          </button>
        ) : (
          <div className="mt-4 space-y-3">
            <p className="flex gap-2 rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-rose-100">
              <AlertTriangle className="size-4 shrink-0" />
              Hay cartas que no coinciden. Puedes cancelar sin pagar o pagar y abrir una disputa: el dinero quedará retenido hasta que administración resuelva.
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              <button type="button" onClick={() => run("cancel")} disabled={pending || props.isSeller} className={btn.secondary}>
                {pending ? <Loader2 className="size-4 animate-spin" /> : <XCircle className="size-4" />}
                Cancelar QR sin pagar
              </button>
              <button type="button" onClick={() => setShowDispute((v) => !v)} disabled={pending || props.isSeller || insufficient || summary.missing > 0} className={`${btn.secondary} text-amber-200`}>
                <Gavel className="size-4" /> Pagar y abrir disputa
              </button>
            </div>
            {summary.missing > 0 && <p className="text-[11px] text-white/45">Para abrir disputa termina de revisar todas las cartas.</p>}
            {showDispute && summary.missing === 0 && (
              <div className="space-y-2 rounded-xl border border-amber-400/30 p-3">
                <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={1500} placeholder="Explica el problema para el equipo de mediación" className={`${input} text-sm`} />
                <textarea value={evidence} onChange={(e) => setEvidence(e.target.value)} rows={2} placeholder="URLs https de fotos (una por línea)" className={`${input} font-mono text-xs`} />
                <button type="button" onClick={() => run("dispute")} disabled={pending || reason.trim().length < 10} className={`${btn.primary} w-full`}>
                  {pending ? <Loader2 className="size-4 animate-spin" /> : <Gavel className="size-4" />}
                  Retener {formatMXN(props.totalCents)} y abrir disputa
                </button>
              </div>
            )}
          </div>
        )}
      </Panel>
    </div>
  );
}
