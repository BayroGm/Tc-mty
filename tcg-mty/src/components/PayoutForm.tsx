"use client";

import { useState, useTransition } from "react";
import { CheckCircle2, Loader2, Send } from "lucide-react";
import { requestPayout } from "@/lib/actions";
import { validateClabe } from "@/lib/clabe";
import { formatMXN } from "@/lib/config";
import { btn, input } from "@/components/ui";

export function PayoutForm({ balanceCents, minPayoutCents, defaultHolder }: { balanceCents: number; minPayoutCents: number; defaultHolder: string }) {
  const [amount, setAmount] = useState("");
  const [clabe, setClabe] = useState("");
  const [holder, setHolder] = useState(defaultHolder);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const digits = clabe.replace(/\D/g, "");
  const check = digits.length === 18 ? validateClabe(digits) : null;
  const amountCents = Math.round((Number(amount) || 0) * 100);
  const valid = check?.ok && amountCents >= minPayoutCents && amountCents <= balanceCents && holder.trim().length >= 3;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await requestPayout({ amountPesos: Number(amount), clabe: digits, accountHolder: holder });
      setFeedback(res);
      if (res.ok) {
        setAmount("");
        setClabe("");
      }
    });
  }

  return (
    <form onSubmit={submit} className="space-y-2.5">
      <div>
        <label className="mb-1 block text-[11px] text-white/45">Monto (MXN)</label>
        <div className="relative">
          <span className="absolute top-1/2 left-3.5 -translate-y-1/2 text-sm text-white/40">$</span>
          <input type="number" min={minPayoutCents / 100} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${input} pl-7 tabular-nums`} />
        </div>
        <button type="button" onClick={() => setAmount(String(balanceCents / 100))} className="mt-1 text-[11px] text-gold hover:underline">
          Retirar todo ({formatMXN(balanceCents)})
        </button>
      </div>
      <div>
        <label className="mb-1 block text-[11px] text-white/45">CLABE interbancaria (18 dígitos)</label>
        <input value={clabe} onChange={(e) => setClabe(e.target.value.replace(/[^\d\s]/g, "").slice(0, 22))} inputMode="numeric" autoComplete="off" className={`${input} font-mono tracking-wider`} />
        {check && <p className={`mt-1 text-[11px] ${check.ok ? "text-emerald-300" : "text-rose-300"}`}>{check.ok ? `✓ ${check.bankName}` : check.message}</p>}
      </div>
      <div>
        <label className="mb-1 block text-[11px] text-white/45">Titular de la cuenta</label>
        <input value={holder} onChange={(e) => setHolder(e.target.value)} className={input} />
      </div>
      {feedback && (
        <p className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs ${feedback.ok ? "bg-emerald-400/10 text-emerald-200" : "bg-rose-500/10 text-rose-200"}`}>
          {feedback.ok && <CheckCircle2 className="size-3.5" />}
          {feedback.message}
        </p>
      )}
      <button type="submit" disabled={!valid || pending} className={`${btn.primary} w-full`}>
        {pending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
        Solicitar retiro
      </button>
    </form>
  );
}
