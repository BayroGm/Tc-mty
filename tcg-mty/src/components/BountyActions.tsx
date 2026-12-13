"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Ban, Crosshair, Loader2, Store, Undo2 } from "lucide-react";
import { apiRequest } from "@/lib/api-client";
import { btn } from "@/components/ui";

function useAction() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  function run(fn: () => Promise<{ ok: boolean; message: string }>, onOk?: () => void) {
    setFeedback(null);
    startTransition(async () => {
      const res = await fn();
      setFeedback(res);
      if (res.ok) {
        onOk?.();
        router.refresh();
      }
    });
  }
  return { pending, feedback, run };
}

function Feedback({ feedback }: { feedback: { ok: boolean; message: string } | null }) {
  if (!feedback) return null;
  return <p className={`mt-2 rounded-lg px-3 py-2 text-xs ${feedback.ok ? "bg-emerald-400/10 text-emerald-200" : "bg-rose-500/10 text-rose-200"}`}>{feedback.message}</p>;
}

export function ClaimBountyButton({ bountyId, canClaimAsStore, compact = false }: { bountyId: string; canClaimAsStore: boolean; compact?: boolean }) {
  const { pending, feedback, run } = useAction();
  const claim = (asStore: boolean) =>
    run(async () => {
      const res = await apiRequest<{ claim: { depositCode: string } }>(`/api/bounties/${bountyId}/claim`, { body: { asStore } });
      return res.ok ? { ok: true, message: `¡Reclamado! Tu código de depósito es ${res.data.claim.depositCode}. Tienes 48 h.` } : { ok: false, message: res.message };
    });
  return (
    <div>
      <div className={`flex gap-2 ${compact ? "" : "flex-col sm:flex-row"}`}>
        <button type="button" disabled={pending} onClick={() => claim(false)} className={`${btn.primary} ${compact ? "w-full py-2" : "flex-1"}`}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Crosshair className="size-4" />}
          ¡Yo la tengo!
        </button>
        {canClaimAsStore && (
          <button type="button" disabled={pending} onClick={() => claim(true)} className={`${btn.secondary} ${compact ? "w-full py-2" : ""}`}>
            <Store className="size-4" /> Reclamar para mi tienda
          </button>
        )}
      </div>
      <Feedback feedback={feedback} />
    </div>
  );
}

export function CancelBountyButton({ bountyId }: { bountyId: string }) {
  const { pending, feedback, run } = useAction();
  const [confirm, setConfirm] = useState(false);
  return (
    <div>
      {confirm ? (
        <div className="flex gap-2">
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              run(async () => {
                const res = await apiRequest<{ message: string }>(`/api/bounties/${bountyId}`, { method: "DELETE" });
                return res.ok ? { ok: true, message: res.data.message } : { ok: false, message: res.message };
              })
            }
            className={`${btn.secondary} border-rose-400/40 text-rose-200`}
          >
            {pending ? <Loader2 className="size-4 animate-spin" /> : <Ban className="size-4" />} Sí, cancelar y reembolsar
          </button>
          <button type="button" onClick={() => setConfirm(false)} className={btn.ghost}>
            No
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => setConfirm(true)} className={btn.ghost}>
          <Ban className="size-4" /> Cancelar bounty
        </button>
      )}
      <Feedback feedback={feedback} />
    </div>
  );
}

export function ReleaseClaimButton({ bountyId, penalty }: { bountyId: string; penalty: number }) {
  const { pending, feedback, run } = useAction();
  const [confirm, setConfirm] = useState(false);
  return (
    <div>
      {confirm ? (
        <div className="space-y-2">
          <p className="text-xs text-amber-200">Liberar el reclamo baja tu reputación {penalty} puntos (no liberarlo y no depositar la baja más).</p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                run(async () => {
                  const res = await apiRequest<{ message: string }>(`/api/bounties/${bountyId}/release`, { body: {} });
                  return res.ok ? { ok: true, message: res.data.message } : { ok: false, message: res.message };
                })
              }
              className={btn.secondary}
            >
              {pending ? <Loader2 className="size-4 animate-spin" /> : <Undo2 className="size-4" />} Liberar
            </button>
            <button type="button" onClick={() => setConfirm(false)} className={btn.ghost}>
              Mantener
            </button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setConfirm(true)} className={btn.ghost}>
          <Undo2 className="size-4" /> Ya no la tengo
        </button>
      )}
      <Feedback feedback={feedback} />
    </div>
  );
}
