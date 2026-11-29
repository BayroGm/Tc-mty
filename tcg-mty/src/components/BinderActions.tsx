"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Smartphone, XCircle } from "lucide-react";
import { cancelQrCheckout, switchUser } from "@/lib/actions";
import { btn } from "@/components/ui";

export function OpenAsBuyerButton({ handle, name, code }: { handle: string; name: string; code: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          await switchUser(handle, true);
          router.push(`/checkout/${code}`);
        })
      }
      className={`${btn.secondary} mt-5 w-full`}
    >
      {pending ? <Loader2 className="size-4 animate-spin" /> : <Smartphone className="size-4" />}
      Simular escaneo como {name}
    </button>
  );
}

export function CancelBinderButton({ code }: { code: string }) {
  const [pending, startTransition] = useTransition();
  return (
    <button type="button" disabled={pending} onClick={() => startTransition(() => cancelQrCheckout(code))} className={`${btn.ghost} mt-4 w-full text-rose-300`}>
      {pending ? <Loader2 className="size-4 animate-spin" /> : <XCircle className="size-4" />}
      Cancelar QR
    </button>
  );
}
