"use client";

import { useState, useTransition } from "react";
import { Check, Loader2, X } from "lucide-react";
import { processPayout } from "@/lib/actions";
import { btn, input } from "@/components/ui";

export function PayoutDecision({ payoutId }: { payoutId: string }) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function decide(decision: "PAID" | "REJECTED") {
    startTransition(async () => {
      const res = await processPayout(payoutId, decision, reason);
      setMessage(res.message);
    });
  }

  return (
    <div className="mt-2.5">
      {rejecting ? (
        <div className="flex gap-2">
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Motivo del rechazo" className={`${input} py-1.5 text-xs`} />
          <button type="button" disabled={pending} onClick={() => decide("REJECTED")} className={`${btn.secondary} px-3 py-1.5 text-xs text-rose-200`}>
            {pending ? <Loader2 className="size-3.5 animate-spin" /> : "Rechazar"}
          </button>
          <button type="button" onClick={() => setRejecting(false)} className={`${btn.ghost} px-2 py-1.5 text-xs`}>
            Volver
          </button>
        </div>
      ) : (
        <div className="flex gap-2">
          <button type="button" disabled={pending} onClick={() => decide("PAID")} className={`${btn.primary} px-3 py-1.5 text-xs`}>
            {pending ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
            Marcar pagado (SPEI)
          </button>
          <button type="button" disabled={pending} onClick={() => setRejecting(true)} className={`${btn.secondary} px-3 py-1.5 text-xs`}>
            <X className="size-3.5" /> Rechazar
          </button>
        </div>
      )}
      {message && <p className="mt-1.5 text-[11px] text-white/55">{message}</p>}
    </div>
  );
}
