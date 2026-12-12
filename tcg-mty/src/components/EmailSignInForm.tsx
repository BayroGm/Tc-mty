"use client";

import { useActionState } from "react";
import { Loader2, Mail } from "lucide-react";
import { signInWithEmail } from "@/lib/auth-actions";
import { btn, input } from "@/components/ui";

export function EmailSignInForm({ callbackUrl }: { callbackUrl: string }) {
  const [state, action, pending] = useActionState(signInWithEmail, { error: null });
  return (
    <form action={action} className="space-y-2.5">
      <input type="hidden" name="callbackUrl" value={callbackUrl} />
      <label className="block">
        <span className="mb-1 block text-[11px] text-white/50">Correo electrónico</span>
        <input type="email" name="email" required autoComplete="email" placeholder="tu@correo.com" className={input} />
      </label>
      {state.error && <p className="text-xs text-rose-300">{state.error}</p>}
      <button type="submit" disabled={pending} className={`${btn.secondary} w-full`}>
        {pending ? <Loader2 className="size-4 animate-spin" /> : <Mail className="size-4" />}
        Enviarme un enlace mágico
      </button>
    </form>
  );
}
