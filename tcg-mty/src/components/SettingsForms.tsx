"use client";

import { useState, useTransition } from "react";
import { BellOff, BellRing, CheckCircle2, Loader2, MessageCircle, Save, Send, Unlink } from "lucide-react";
import { confirmPhoneCode, requestPhoneCode, setWhatsAppNotifications, unlinkPhone, updatePublicProfile, type SettingsResult } from "@/lib/settings-actions";
import { btn, input } from "@/components/ui";

function Feedback({ result }: { result: SettingsResult | null }) {
  if (!result) return null;
  return (
    <p role="status" className={`text-xs ${result.ok ? "text-emerald-300" : "text-rose-300"}`}>
      {result.message}
      {result.devCode && (
        <span className="mt-1 block font-mono text-sm text-amber-200">
          Código (solo desarrollo): <strong>{result.devCode}</strong>
        </span>
      )}
    </p>
  );
}

export function WhatsAppSettings({
  phone,
  verified,
  enabled,
  configured,
}: {
  phone: string | null;
  verified: boolean;
  enabled: boolean;
  configured: boolean;
}) {
  const [number, setNumber] = useState(verified ? "" : (phone?.replace(/^\+52/, "") ?? ""));
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [result, setResult] = useState<SettingsResult | null>(null);
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState(!verified);

  const run = (fn: () => Promise<SettingsResult>, after?: (r: SettingsResult) => void) =>
    startTransition(async () => {
      const r = await fn();
      setResult(r);
      after?.(r);
    });

  return (
    <div className="space-y-4">
      {verified && phone && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-emerald-400/30 bg-emerald-400/10 p-3">
          <CheckCircle2 className="size-5 text-emerald-300" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">
              +52 {phone.slice(3, 5)} {phone.slice(5, 9)} {phone.slice(9)}
            </p>
            <p className="text-[11px] text-white/55">Verificado · avisos {enabled ? "activos" : "en pausa"}</p>
          </div>
          <button type="button" disabled={pending} onClick={() => run(() => setWhatsAppNotifications(!enabled))} className={enabled ? btn.secondary : btn.primary}>
            {pending ? <Loader2 className="size-4 animate-spin" /> : enabled ? <BellOff className="size-4" /> : <BellRing className="size-4" />}
            {enabled ? "Pausar avisos" : "Activar avisos"}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              run(unlinkPhone, (r) => {
                if (r.ok) {
                  setEditing(true);
                  setCodeSent(false);
                }
              })
            }
            className={btn.ghost}
          >
            <Unlink className="size-4" /> Desvincular
          </button>
        </div>
      )}

      {verified && !editing && (
        <button type="button" onClick={() => setEditing(true)} className="text-xs text-white/55 underline underline-offset-2 hover:text-white">
          Cambiar de número
        </button>
      )}

      {editing && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => requestPhoneCode(number),
              (r) => r.ok && setCodeSent(true),
            );
          }}
          className="space-y-2"
        >
          <label className="block">
            <span className="mb-1 block text-[11px] text-white/50">Celular con WhatsApp (México)</span>
            <div className="flex gap-2">
              <span className="grid place-items-center rounded-xl border border-line bg-panel-2 px-3 text-sm font-semibold text-white/70">🇲🇽 +52</span>
              <input
                value={number}
                onChange={(e) => setNumber(e.target.value.replace(/\D/g, "").slice(0, 10))}
                inputMode="tel"
                autoComplete="tel-national"
                placeholder="81 1234 5678"
                className={`${input} font-mono tracking-wider`}
                aria-label="Número de 10 dígitos"
              />
              <button type="submit" disabled={pending || number.length !== 10} className={btn.primary}>
                {pending && !codeSent ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
                <span className="hidden sm:inline">{codeSent ? "Reenviar" : "Enviar código"}</span>
              </button>
            </div>
          </label>
          {!configured && (
            <p className="text-[11px] text-amber-200/80">
              {process.env.NODE_ENV === "production"
                ? "Las notificaciones por WhatsApp estarán disponibles muy pronto. Mientras tanto te avisamos en la app."
                : "WhatsApp Business no está configurado en desarrollo: el código aparece aquí y en la consola del servidor."}
            </p>
          )}
        </form>
      )}

      {editing && codeSent && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => confirmPhoneCode(code),
              (r) => {
                if (r.ok) {
                  setEditing(false);
                  setCodeSent(false);
                  setCode("");
                }
              },
            );
          }}
          className="flex gap-2"
        >
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="••••••"
            className={`${input} max-w-40 text-center font-mono text-lg tracking-[0.4em]`}
            aria-label="Código de 6 dígitos"
            autoFocus
          />
          <button type="submit" disabled={pending || code.length !== 6} className={btn.primary}>
            {pending ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />} Verificar
          </button>
        </form>
      )}

      <Feedback result={result} />

      <div className="rounded-xl border border-line bg-white/[0.02] p-3 text-[11px] text-white/55">
        <p className="mb-1 flex items-center gap-1.5 font-semibold text-white/75">
          <MessageCircle className="size-3.5 text-emerald-300" /> Te avisamos por WhatsApp solo en eventos críticos:
        </p>
        <ul className="ml-5 list-disc space-y-0.5">
          <li>Venta confirmada: recordatorio para depositar en tienda (72 h).</li>
          <li>Carta, bounty o intercambio listo para recoger, con tu PIN.</li>
          <li>Ofertas, contraofertas y propuestas de intercambio recibidas.</li>
          <li>Alertas de precio de tu Watchlist.</li>
        </ul>
      </div>
    </div>
  );
}

export function PublicProfileForm({ handle, tagline }: { handle: string; tagline: string }) {
  const [values, setValues] = useState({ handle, tagline });
  const [result, setResult] = useState<SettingsResult | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => setResult(await updatePublicProfile(values)));
      }}
      className="space-y-3"
    >
      <label className="block">
        <span className="mb-1 block text-[11px] text-white/50">Usuario (tu enlace será tcgmty.mx/@usuario)</span>
        <div className="flex">
          <span className="grid place-items-center rounded-l-xl border border-r-0 border-line bg-panel-2 px-3 text-sm text-white/50">@</span>
          <input
            value={values.handle}
            onChange={(e) => setValues((v) => ({ ...v, handle: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 32) }))}
            className={`${input} rounded-l-none`}
            autoComplete="off"
            spellCheck={false}
          />
        </div>
      </label>
      <label className="block">
        <span className="mb-1 block text-[11px] text-white/50">Frase de tu carpeta (opcional)</span>
        <input value={values.tagline} onChange={(e) => setValues((v) => ({ ...v, tagline: e.target.value.slice(0, 140) }))} placeholder="Ej. Juego Commander los viernes en Goblin Depot" className={input} />
      </label>
      <Feedback result={result} />
      <button type="submit" disabled={pending} className={btn.primary}>
        {pending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Guardar
      </button>
    </form>
  );
}
