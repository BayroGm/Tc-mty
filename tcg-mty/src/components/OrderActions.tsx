"use client";

import { useState, useTransition } from "react";
import { Loader2, XCircle } from "lucide-react";
import { cancelOrder } from "@/lib/actions";
import { btn } from "@/components/ui";

export function CancelOrderButton({ orderId }: { orderId: string }) {
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div>
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (!confirm("¿Cancelar el pedido y reembolsar el Escrow?")) return;
          startTransition(async () => {
            const res = await cancelOrder(orderId);
            setMsg(res.message);
          });
        }}
        className={`${btn.ghost} w-full text-rose-300 hover:text-rose-200`}
      >
        {pending ? <Loader2 className="size-4 animate-spin" /> : <XCircle className="size-4" />}
        Cancelar y reembolsar
      </button>
      {msg && <p className="mt-1 text-center text-xs text-white/50">{msg}</p>}
    </div>
  );
}
