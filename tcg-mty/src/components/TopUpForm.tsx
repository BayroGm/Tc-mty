"use client";

import { useState, useTransition } from "react";
import { CreditCard, Loader2 } from "lucide-react";
import { startTopUp } from "@/lib/cart-actions";
import { formatMXN } from "@/lib/config";
import { btn, input } from "@/components/ui";

export function TopUpForm({ enabled, minCents }: { enabled: boolean; minCents: number }) {
  const [amount, setAmount] = useState("500");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await startTopUp(Number(amount));
      if (!res.ok) setError(res.message);
      else if (res.redirectUrl) window.location.assign(res.redirectUrl);
    });
  }

  if (!enabled) return <p className="text-xs text-amber-200">Las recargas no están habilitadas en este servidor.</p>;

  return (
    <form onSubmit={submit} className="space-y-2">
      <div className="flex gap-1.5">
        {[300, 500, 1000, 2000].map((v) => (
          <button key={v} type="button" onClick={() => setAmount(String(v))} className={`flex-1 rounded-lg py-1.5 text-xs font-semibold ${amount === String(v) ? "bg-white text-ink" : "bg-white/[0.05] text-white/60"}`}>
            ${v.toLocaleString("es-MX")}
          </button>
        ))}
      </div>
      <div className="relative">
        <span className="absolute top-1/2 left-3.5 -translate-y-1/2 text-sm text-white/40">$</span>
        <input type="number" min={minCents / 100} step="1" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${input} pl-7 tabular-nums`} />
      </div>
      {error && <p className="text-xs text-rose-300">{error}</p>}
      <button type="submit" disabled={pending || Number(amount) * 100 < minCents} className={`${btn.primary} w-full`}>
        {pending ? <Loader2 className="size-4 animate-spin" /> : <CreditCard className="size-4" />}
        Recargar {Number(amount) > 0 ? formatMXN(Math.round(Number(amount) * 100)) : ""}
      </button>
    </form>
  );
}
