"use client";

import { useState, useTransition } from "react";
import { Eye, Gavel, Loader2 } from "lucide-react";
import { markDisputeUnderReview, resolveDisputeAction } from "@/lib/admin-actions";
import { formatMXN } from "@/lib/config";
import { btn, input } from "@/components/ui";

type ResolutionType = "RELEASE_SELLER" | "REFUND_BUYER" | "PARTIAL_REFUND" | "NO_ACTION";

export function DisputeConsole({ disputeId, status, frozenCents, hasFunds }: { disputeId: string; status: string; frozenCents: number; hasFunds: boolean }) {
  const [type, setType] = useState<ResolutionType>(hasFunds ? "RELEASE_SELLER" : "NO_ACTION");
  const [refund, setRefund] = useState("");
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const options: { value: ResolutionType; label: string; detail: string }[] = hasFunds
    ? [
        { value: "RELEASE_SELLER", label: "Liberar 100% al vendedor", detail: `${formatMXN(frozenCents)} menos comisión y retención` },
        { value: "REFUND_BUYER", label: "Reembolsar 100% al comprador", detail: `${formatMXN(frozenCents)} a su Wallet; el inventario se repone` },
        { value: "PARTIAL_REFUND", label: "Reembolso parcial", detail: "El resto se libera al vendedor" },
      ]
    : [{ value: "NO_ACTION", label: "Cerrar sin movimientos", detail: "No hay fondos congelados (p. ej. contracargo o pago marcado)" }];

  const refundCents = Math.round((Number(refund) || 0) * 100);
  const partialValid = type !== "PARTIAL_REFUND" || (refundCents > 0 && refundCents < frozenCents);

  function resolve() {
    if (!confirm("Esta resolución mueve dinero y no se puede deshacer. ¿Continuar?")) return;
    setMessage(null);
    startTransition(async () => {
      const res = await resolveDisputeAction(disputeId, { type, refundPesos: Number(refund), note });
      setMessage({ ok: res.ok, text: res.message });
    });
  }

  return (
    <div className="mt-4 border-t border-line pt-4">
      <div className="grid gap-2 sm:grid-cols-3">
        {options.map((o) => (
          <label key={o.value} className={`cursor-pointer rounded-xl border p-3 text-sm transition ${type === o.value ? "border-gold/60 bg-gold/10" : "border-line hover:bg-white/[0.03]"}`}>
            <input type="radio" name={`res-${disputeId}`} value={o.value} checked={type === o.value} onChange={() => setType(o.value)} className="sr-only" />
            <span className="block font-semibold">{o.label}</span>
            <span className="block text-[11px] text-white/50">{o.detail}</span>
          </label>
        ))}
      </div>
      {type === "PARTIAL_REFUND" && (
        <label className="mt-3 block max-w-xs">
          <span className="mb-1 block text-[11px] text-white/50">Monto a reembolsar al comprador (MXN, menor a {formatMXN(frozenCents)})</span>
          <input type="number" min={1} step="0.01" value={refund} onChange={(e) => setRefund(e.target.value)} className={`${input} tabular-nums`} />
        </label>
      )}
      <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} placeholder="Justificación (se notifica a ambas partes)" className={`${input} mt-3 text-sm`} />
      {message && <p className={`mt-2 rounded-lg px-3 py-2 text-xs ${message.ok ? "bg-emerald-400/10 text-emerald-200" : "bg-rose-500/10 text-rose-200"}`}>{message.text}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={resolve} disabled={pending || note.trim().length < 5 || !partialValid} className={btn.primary}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Gavel className="size-4" />}
          Ejecutar resolución
        </button>
        {status === "OPEN" && (
          <button type="button" disabled={pending} onClick={() => startTransition(async () => setMessage({ ok: true, text: (await markDisputeUnderReview(disputeId)).message }))} className={btn.secondary}>
            <Eye className="size-4" /> Marcar en revisión
          </button>
        )}
      </div>
    </div>
  );
}
