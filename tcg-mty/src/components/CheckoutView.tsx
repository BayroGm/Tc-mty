"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, CheckCircle2, Loader2, Lock, Repeat, ShieldAlert } from "lucide-react";
import { payQrCheckout, switchUser } from "@/lib/actions";
import { formatMXN } from "@/lib/config";
import { CardImage } from "@/components/CardImage";
import { ConditionBadge, FinishBadge, GameBadge, LanguageBadge } from "@/components/CardBadges";
import { Countdown } from "@/components/Countdown";
import { Avatar, Panel, btn } from "@/components/ui";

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

const CHECKLIST = [
  { id: "identity", title: "Carta correcta", detail: "Nombre, edición y número de colección coinciden con la foto." },
  { id: "condition", title: "Condición revisada", detail: "Revisé esquinas, bordes, superficie y doblez contra NM / LP / MP." },
  { id: "finish", title: "Acabado e idioma", detail: "El Foil/Normal y el idioma (EN/ES) son los anunciados." },
  { id: "authentic", title: "Autenticidad", detail: "Prueba de luz, textura y tipografía. No es proxy ni réplica." },
];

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
  const router = useRouter();
  const [checked, setChecked] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [paid, setPaid] = useState(props.status === "PAID");
  const [pending, startTransition] = useTransition();
  const complete = checked.length === CHECKLIST.length;
  const insufficient = props.balanceCents < props.totalCents;

  function pay() {
    setError(null);
    startTransition(async () => {
      const res = await payQrCheckout(props.code, checked);
      if (res.ok) setPaid(true);
      else setError(res.message);
    });
  }

  function backToSeller() {
    startTransition(async () => {
      await switchUser(props.sellerHandle, true);
      router.push(`/carpeta/${props.code}`);
    });
  }

  if (paid) {
    return (
      <div className="mx-auto max-w-md pt-6 text-center">
        <CheckCircle2 className="mx-auto mb-4 size-16 text-emerald-400" />
        <h1 className="text-2xl font-bold">Pago completado</h1>
        <p className="mt-2 text-sm text-white/60">
          {props.buyerName ?? props.currentUserName} pagó {formatMXN(props.totalCents)} a {props.sellerName}. ¡Recibe tus {props.items.length} cartas en mano!
        </p>
        <button type="button" onClick={backToSeller} disabled={pending} className={`${btn.secondary} mt-6`}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Repeat className="size-4" />}
          Ver confirmación como {props.sellerName}
        </button>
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
          Estás viendo tu propio QR. Cambia a <b>Modo Comprador</b> en la barra Demo para pagar.
        </div>
      )}

      <Panel className="p-4">
        <ul className="divide-y divide-line">
          {props.items.map((i) => (
            <li key={i.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
              <CardImage src={i.imageUrl} alt={i.cardName} foil={i.finish === "FOIL"} className="w-14 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{i.cardName}</p>
                <p className="truncate text-xs text-white/45">
                  {i.setName} · <span className="uppercase">{i.setCode}</span>
                </p>
                <div className="mt-1 flex flex-wrap gap-1">
                  <GameBadge game={i.game} />
                  <ConditionBadge condition={i.condition} />
                  <FinishBadge finish={i.finish} game={i.game} />
                  <LanguageBadge language={i.language} />
                </div>
              </div>
              <p className="font-semibold tabular-nums">{formatMXN(i.priceCents)}</p>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel className="mt-4 p-4">
        <p className="mb-1 flex items-center gap-2 text-sm font-semibold">
          <ShieldAlert className="size-4 text-gold" /> Checklist de verificación física en mesa
        </p>
        <p className="mb-3 text-xs text-white/50">En ventas presenciales no hay Escrow: revisa cada carta antes de pagar.</p>
        <div className="space-y-2">
          {CHECKLIST.map((c) => {
            const on = checked.includes(c.id);
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setChecked((cur) => (on ? cur.filter((x) => x !== c.id) : [...cur, c.id]))}
                className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left transition ${on ? "border-emerald-400/40 bg-emerald-400/[0.07]" : "border-line hover:bg-white/[0.03]"}`}
              >
                <span className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border-2 ${on ? "border-emerald-400 bg-emerald-400 text-ink" : "border-white/30"}`}>
                  {on && <Check className="size-3" strokeWidth={4} />}
                </span>
                <span>
                  <span className="block text-sm font-medium">{c.title}</span>
                  <span className="block text-xs text-white/50">{c.detail}</span>
                </span>
              </button>
            );
          })}
        </div>
      </Panel>

      <Panel className="mt-4 p-4">
        <div className="flex items-center justify-between text-sm">
          <span className="text-white/55">Tu saldo ({props.currentUserName})</span>
          <span className={`tabular-nums ${insufficient ? "text-rose-300" : ""}`}>{formatMXN(props.balanceCents)}</span>
        </div>
        <div className="mt-1 flex items-center justify-between text-lg font-bold">
          <span>Total</span>
          <span className="tabular-nums">{formatMXN(props.totalCents)}</span>
        </div>
        {error && <p className="mt-3 rounded-lg bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{error}</p>}
        <button type="button" onClick={pay} disabled={!complete || pending || props.isSeller || insufficient} className={`${btn.primary} mt-4 w-full py-3`}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Lock className="size-4" />}
          {insufficient ? "Saldo insuficiente" : complete ? `Confirmar y pagar ${formatMXN(props.totalCents)}` : `Completa el checklist (${checked.length}/${CHECKLIST.length})`}
        </button>
      </Panel>
    </div>
  );
}
