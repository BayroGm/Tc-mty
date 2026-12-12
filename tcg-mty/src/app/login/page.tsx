import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { getOptionalUser } from "@/lib/session";
import { signInWithGoogle } from "@/lib/auth-actions";
import { Panel, PageSkeleton } from "@/components/ui";
import { EmailSignInForm } from "@/components/EmailSignInForm";

const ERRORS: Record<string, string> = {
  OAuthAccountNotLinked: "Ese correo ya está registrado con otro método. Entra con el método que usaste la primera vez.",
  AccessDenied: "Tu cuenta no tiene acceso. Si crees que es un error, contáctanos.",
  Verification: "El enlace expiró o ya fue usado. Solicita uno nuevo.",
  Configuration: "El inicio de sesión no está configurado correctamente en el servidor.",
};

export default function LoginPage(props: PageProps<"/login">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Login {...props} />
    </Suspense>
  );
}

async function Login({ searchParams }: PageProps<"/login">) {
  const [sp, user] = await Promise.all([searchParams, getOptionalUser()]);
  const callbackUrl = typeof sp.callbackUrl === "string" && sp.callbackUrl.startsWith("/") && !sp.callbackUrl.startsWith("//") ? sp.callbackUrl : "/";
  if (user) redirect(callbackUrl);
  const error = typeof sp.error === "string" ? (ERRORS[sp.error] ?? "No pudimos iniciar tu sesión. Intenta de nuevo.") : null;
  const googleEnabled = Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET);
  const emailEnabled = Boolean(process.env.AUTH_RESEND_KEY);

  return (
    <div className="mx-auto max-w-sm pt-6">
      <div className="mb-6 text-center">
        <span className="mx-auto mb-3 grid size-12 place-items-center rounded-2xl bg-gradient-to-br from-gold to-mana text-sm font-black text-ink">MTY</span>
        <h1 className="text-2xl font-bold tracking-tight">Entra a TCG MTY</h1>
        <p className="mt-1 text-sm text-white/55">Compra y vende cartas en Monterrey con Escrow y entrega en tiendas afiliadas.</p>
      </div>
      <Panel className="space-y-4 p-5">
        {error && <p className="rounded-lg bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{error}</p>}
        {googleEnabled && (
          <form action={signInWithGoogle}>
            <input type="hidden" name="callbackUrl" value={callbackUrl} />
            <button type="submit" className="flex w-full items-center justify-center gap-2.5 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-ink hover:bg-white/90">
              <svg viewBox="0 0 24 24" className="size-4" aria-hidden>
                <path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.6 3.9-5.5 3.9-3.3 0-6-2.7-6-6.1s2.7-6.1 6-6.1c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.3 14.6 2.3 12 2.3 6.6 2.3 2.3 6.6 2.3 12s4.3 9.7 9.7 9.7c5.6 0 9.3-3.9 9.3-9.5 0-.6-.1-1.1-.2-1.6H12z" />
              </svg>
              Continuar con Google
            </button>
          </form>
        )}
        {googleEnabled && emailEnabled && (
          <div className="flex items-center gap-3 text-[11px] text-white/35">
            <span className="h-px flex-1 bg-line" /> o con tu correo <span className="h-px flex-1 bg-line" />
          </div>
        )}
        {emailEnabled && <EmailSignInForm callbackUrl={callbackUrl} />}
        {!googleEnabled && !emailEnabled && (
          <p className="text-sm text-amber-200">No hay métodos de acceso configurados. Define AUTH_GOOGLE_ID/AUTH_GOOGLE_SECRET o AUTH_RESEND_KEY en el servidor.</p>
        )}
      </Panel>
      <p className="mt-4 flex items-start gap-2 text-[11px] text-white/40">
        <ShieldCheck className="size-4 shrink-0 text-emerald-300/70" />
        Al crear tu cuenta abrimos tu Wallet en $0. Nunca guardamos datos de tarjeta: los pagos se procesan en Mercado Pago.
      </p>
    </div>
  );
}
