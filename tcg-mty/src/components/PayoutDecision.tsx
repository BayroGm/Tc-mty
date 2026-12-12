"use client";

import { useState, useTransition } from "react";
import { Check, Loader2, X } from "lucide-react";
import { processPayout } from "@/lib/admin-actions";
import { btn, input } from "@/components/ui";

export function PayoutDecision({ payoutId }: { payoutId: string }) {
  const [mode, setMode] = useState<"idle" | "pay" | "reject">("idle");
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function decide(decision: "PAID" | "REJECTED") {
    startTransition(async () => {
      const res = await processPayout(payoutId, decision, { speiReference: reference, reason });
      setMessage(res.message);
    });
  }

  return (
    <div className="mt-2.5">
      {mode === "idle" && (
        <div className="flex gap-2">
          <button type="button" onClick={() => setMode("pay")} className={`${btn.primary} px-3 py-1.5 text-xs`}>
            <Check className="size-3.5" /> Registrar pago SPEI
          </button>
          <button type="button" onClick={() => setMode("reject")} className={`${btn.secondary} px-3 py-1.5 text-xs`}>
            <X className="size-3.5" /> Rechazar
          </button>
        </div>
      )}
      {mode === "pay" && (
        <div className="flex gap-2">
          <input
            value={reference}
            onChange={(e) => setReference(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 30))}
            placeholder="Clave de rastreo SPEI"
            className={`${input} py-1.5 font-mono text-xs`}
          />
          <button type="button" disabled={pending || reference.length < 6} onClick={() => decide("PAID")} className={`${btn.primary} px-3 py-1.5 text-xs`}>
            {pending ? <Loader2 className="size-3.5 animate-spin" /> : "Confirmar"}
          </button>
          <button type="button" onClick={() => setMode("idle")} className={`${btn.ghost} px-2 py-1.5 text-xs`}>
            Volver
          </button>
        </div>
      )}
      {mode === "reject" && (
        <div className="flex gap-2">
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Motivo del rechazo" className={`${input} py-1.5 text-xs`} />
          <button type="button" disabled={pending} onClick={() => decide("REJECTED")} className={`${btn.secondary} px-3 py-1.5 text-xs text-rose-200`}>
            {pending ? <Loader2 className="size-3.5 animate-spin" /> : "Rechazar"}
          </button>
          <button type="button" onClick={() => setMode("idle")} className={`${btn.ghost} px-2 py-1.5 text-xs`}>
            Volver
          </button>
        </div>
      )}
      {message && <p className="mt-1.5 text-[11px] text-white/55">{message}</p>}
    </div>
  );
}
