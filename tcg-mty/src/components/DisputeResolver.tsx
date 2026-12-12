"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { resolveDispute } from "@/lib/admin-actions";
import { btn, input } from "@/components/ui";

const OPTIONS = [
  { value: "UNDER_REVIEW", label: "En revisión" },
  { value: "RESOLVED_BUYER", label: "A favor del comprador" },
  { value: "RESOLVED_SELLER", label: "A favor del vendedor" },
  { value: "CLOSED", label: "Cerrar" },
] as const;

export function DisputeResolver({ disputeId, status }: { disputeId: string; status: string }) {
  const [next, setNext] = useState<(typeof OPTIONS)[number]["value"]>(status === "OPEN" ? "UNDER_REVIEW" : "RESOLVED_BUYER");
  const [resolution, setResolution] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      <select value={next} onChange={(e) => setNext(e.target.value as typeof next)} className={`${input} w-auto py-1.5 text-xs`}>
        {OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <input value={resolution} onChange={(e) => setResolution(e.target.value)} placeholder="Resolución / notas" className={`${input} min-w-40 flex-1 py-1.5 text-xs`} />
      <button
        type="button"
        disabled={pending}
        onClick={() => startTransition(async () => setMessage((await resolveDispute(disputeId, next, resolution)).message))}
        className={`${btn.secondary} px-3 py-1.5 text-xs`}
      >
        {pending ? <Loader2 className="size-3.5 animate-spin" /> : "Guardar"}
      </button>
      {message && <p className="w-full text-[11px] text-white/55">{message}</p>}
    </div>
  );
}
