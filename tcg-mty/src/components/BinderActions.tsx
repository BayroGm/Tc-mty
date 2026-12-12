"use client";

import { useTransition } from "react";
import { Loader2, XCircle } from "lucide-react";
import { cancelQrCheckout } from "@/lib/actions";
import { btn } from "@/components/ui";

export function CancelBinderButton({ code }: { code: string }) {
  const [pending, startTransition] = useTransition();
  return (
    <button type="button" disabled={pending} onClick={() => startTransition(() => cancelQrCheckout(code))} className={`${btn.ghost} mt-4 w-full text-rose-300`}>
      {pending ? <Loader2 className="size-4 animate-spin" /> : <XCircle className="size-4" />}
      Cancelar QR
    </button>
  );
}
