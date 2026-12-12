"use client";

import { useState, useTransition } from "react";
import { Gavel, ImagePlus, Loader2 } from "lucide-react";
import { addEvidenceToDispute, openDisputeForOrder } from "@/lib/actions";
import { btn, input } from "@/components/ui";

export function OrderDisputeForm({ orderId }: { orderId: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [evidence, setEvidence] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`${btn.ghost} w-full text-amber-200`}>
        <Gavel className="size-4" /> Reportar un problema
      </button>
    );
  }
  return (
    <div className="space-y-2 rounded-xl border border-amber-400/30 p-3">
      <p className="text-xs text-white/60">Congelamos el pago en Escrow hasta que el equipo revise. No recojas la carta si no coincide con lo anunciado.</p>
      <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={1500} placeholder="¿Qué pasó? (condición distinta, edición equivocada, no se presentó…)" className={`${input} text-sm`} />
      <textarea value={evidence} onChange={(e) => setEvidence(e.target.value)} rows={2} placeholder="URLs https de fotos (una por línea)" className={`${input} font-mono text-xs`} />
      {message && <p className={`text-xs ${message.ok ? "text-emerald-300" : "text-rose-300"}`}>{message.text}</p>}
      <button
        type="button"
        disabled={pending || reason.trim().length < 10}
        onClick={() =>
          startTransition(async () => {
            const res = await openDisputeForOrder(orderId, { reason, evidenceUrls: evidence.split(/\s+/).filter(Boolean) });
            setMessage({ ok: res.ok, text: res.message });
          })
        }
        className={`${btn.primary} w-full`}
      >
        {pending ? <Loader2 className="size-4 animate-spin" /> : <Gavel className="size-4" />}
        Abrir disputa
      </button>
    </div>
  );
}

export function DisputeEvidenceForm({ disputeId }: { disputeId: string }) {
  const [urls, setUrls] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <div className="mt-2 space-y-2">
      <textarea value={urls} onChange={(e) => setUrls(e.target.value)} rows={2} placeholder="Agregar URLs https de evidencia (una por línea)" className={`${input} font-mono text-xs`} />
      {message && <p className={`text-xs ${message.ok ? "text-emerald-300" : "text-rose-300"}`}>{message.text}</p>}
      <button
        type="button"
        disabled={pending || !urls.trim()}
        onClick={() =>
          startTransition(async () => {
            const res = await addEvidenceToDispute(disputeId, urls.split(/\s+/).filter(Boolean));
            setMessage({ ok: res.ok, text: res.message });
            if (res.ok) setUrls("");
          })
        }
        className={`${btn.secondary} w-full text-xs`}
      >
        {pending ? <Loader2 className="size-3.5 animate-spin" /> : <ImagePlus className="size-3.5" />}
        Agregar evidencia
      </button>
    </div>
  );
}
