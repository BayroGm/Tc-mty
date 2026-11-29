"use client";

import { useTransition } from "react";
import { Loader2, Plus } from "lucide-react";
import { topUpWallet } from "@/lib/actions";

export function TopUpButtons() {
  const [pending, startTransition] = useTransition();
  return (
    <div className="mt-5 flex flex-wrap items-center gap-2">
      {[500, 2000, 5000].map((amount) => (
        <button
          key={amount}
          type="button"
          disabled={pending}
          onClick={() => startTransition(() => topUpWallet(amount))}
          className="inline-flex items-center gap-1 rounded-full bg-white px-3.5 py-1.5 text-sm font-semibold text-ink transition hover:bg-white/85 disabled:opacity-50"
        >
          <Plus className="size-3.5" /> ${amount.toLocaleString("es-MX")}
        </button>
      ))}
      {pending && <Loader2 className="size-4 animate-spin text-white/60" />}
      <span className="text-xs text-white/40">Recarga ficticia</span>
    </div>
  );
}
