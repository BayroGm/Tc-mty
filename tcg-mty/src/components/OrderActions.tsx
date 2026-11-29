"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Store, XCircle } from "lucide-react";
import { cancelOrder, switchUser } from "@/lib/actions";
import { btn } from "@/components/ui";

export function GoToCounterButton({ handle, code, label }: { handle: string; code: string; label: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          await switchUser(handle, true);
          router.push(`/mostrador?code=${encodeURIComponent(code)}`);
        })
      }
      className={`${btn.secondary} mt-5 w-full`}
    >
      {pending ? <Loader2 className="size-4 animate-spin" /> : <Store className="size-4" />}
      {label}
    </button>
  );
}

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
