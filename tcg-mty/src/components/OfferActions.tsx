"use client";

import { useState, useTransition } from "react";
import { Check, CreditCard, Loader2, Repeat, Undo2, X } from "lucide-react";
import { answerOffer, payAcceptedOffer } from "@/lib/offer-actions";
import { formatMXN } from "@/lib/config";
import { Countdown } from "@/components/Countdown";
import { btn, input } from "@/components/ui";

export function OfferActions(props: {
  offerId: string;
  side: "BUYER" | "SELLER";
  myTurn: boolean;
  open: boolean;
  payable: boolean;
  amountCents: number;
  listTotalCents: number;
  externalCents: number;
  checkoutExpiresAt: string | null;
}) {
  const [countering, setCountering] = useState(false);
  const [amount, setAmount] = useState(String(Math.round((props.amountCents + props.listTotalCents) / 200)));
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  function act(fn: () => Promise<{ ok: boolean; message: string; redirectUrl?: string }>) {
    setMessage(null);
    startTransition(async () => {
      const res = await fn();
      if (res.ok && res.redirectUrl) {
        window.location.assign(res.redirectUrl);
        return;
      }
      setMessage({ ok: res.ok, text: res.message });
      if (res.ok) setCountering(false);
    });
  }

  if (props.payable) {
    return (
      <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-line pt-3">
        <button type="button" disabled={pending} onClick={() => act(() => payAcceptedOffer(props.offerId))} className={btn.primary}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : <CreditCard className="size-4" />}
          Pagar {formatMXN(props.externalCents)}
        </button>
        {props.checkoutExpiresAt && (
          <span className="text-xs text-white/50">
            Cartas apartadas por <Countdown to={props.checkoutExpiresAt} />
          </span>
        )}
        {message && <p className={`w-full text-xs ${message.ok ? "text-emerald-300" : "text-rose-300"}`}>{message.text}</p>}
      </div>
    );
  }

  if (!props.open) return null;

  return (
    <div className="mt-3 border-t border-line pt-3">
      {props.myTurn ? (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              if (confirm(`¿Aceptar ${formatMXN(props.amountCents)}? Se apartará el inventario y ${props.side === "BUYER" ? "se cobrará con tu saldo o Mercado Pago" : "el comprador pagará en Escrow"}.`)) {
                act(() => answerOffer(props.offerId, { action: "ACCEPT" }));
              }
            }}
            className={btn.primary}
          >
            {pending ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
            Aceptar {formatMXN(props.amountCents)}
          </button>
          <button type="button" disabled={pending} onClick={() => setCountering((v) => !v)} className={btn.secondary}>
            <Repeat className="size-4" /> Contraofertar
          </button>
          <button type="button" disabled={pending} onClick={() => act(() => answerOffer(props.offerId, { action: "REJECT" }))} className={`${btn.ghost} text-rose-300`}>
            <X className="size-4" /> Rechazar
          </button>
        </div>
      ) : (
        props.side === "BUYER" && (
          <button type="button" disabled={pending} onClick={() => act(() => answerOffer(props.offerId, { action: "WITHDRAW" }))} className={`${btn.ghost} text-white/60`}>
            <Undo2 className="size-4" /> Retirar oferta
          </button>
        )
      )}
      {countering && props.myTurn && (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="block">
            <span className="mb-1 block text-[11px] text-white/50">Nuevo monto (MXN, menor a {formatMXN(props.listTotalCents)})</span>
            <input type="number" min={10} step="1" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${input} w-36 tabular-nums`} />
          </label>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={280} placeholder="Mensaje (opcional)" className={`${input} min-w-48 flex-1`} />
          <button
            type="button"
            disabled={pending || !(Number(amount) > 0)}
            onClick={() => act(() => answerOffer(props.offerId, { action: "COUNTER", amountPesos: Number(amount), message: note }))}
            className={btn.primary}
          >
            {pending ? <Loader2 className="size-4 animate-spin" /> : <Repeat className="size-4" />}
            Enviar contraoferta
          </button>
        </div>
      )}
      {message && <p className={`mt-2 text-xs ${message.ok ? "text-emerald-300" : "text-rose-300"}`}>{message.text}</p>}
    </div>
  );
}
