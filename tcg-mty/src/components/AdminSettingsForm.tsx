"use client";

import { useState, useTransition } from "react";
import { CheckCircle2, Loader2, Save } from "lucide-react";
import { updateSettings } from "@/lib/admin-actions";
import { btn, input } from "@/components/ui";

type SettingsValues = {
  usdToMxnRate: number;
  escrowFeeBps: number;
  qrFeeBps: number;
  isrWithholdingBps: number;
  isrWithholdingNoRfcBps: number;
  ivaWithholdingBps: number;
  checkoutTtlMinutes: number;
  minTopUpPesos: number;
  depositDeadlineHours: number;
  pickupWindowHours: number;
  qrCheckoutTtlMinutes: number;
  minPayoutPesos: number;
  tradeFeePesos: number;
};

const FIELDS: { key: keyof SettingsValues; label: string; hint: string; step: string; asPercent?: boolean }[] = [
  { key: "usdToMxnRate", label: "Tipo de cambio USD → MXN", hint: "Re-precia publicaciones indexadas", step: "0.01" },
  { key: "escrowFeeBps", label: "Comisión Escrow (%)", hint: "Ventas con entrega en tienda", step: "0.1", asPercent: true },
  { key: "qrFeeBps", label: "Comisión QR en mesa (%)", hint: "Ventas presenciales", step: "0.1", asPercent: true },
  { key: "isrWithholdingBps", label: "Retención ISR con RFC (%)", hint: "Art. 113-A LISR (valida con tu contador)", step: "0.01", asPercent: true },
  { key: "isrWithholdingNoRfcBps", label: "Retención ISR sin RFC (%)", hint: "Vendedores sin RFC registrado", step: "0.01", asPercent: true },
  { key: "ivaWithholdingBps", label: "Retención IVA (%)", hint: "0 si no aplica", step: "0.01", asPercent: true },
  { key: "checkoutTtlMinutes", label: "Apartado en checkout (min)", hint: "Tiempo para pagar OXXO/SPEI", step: "1" },
  { key: "minTopUpPesos", label: "Recarga mínima (MXN)", hint: "Mercado Pago", step: "1" },
  { key: "depositDeadlineHours", label: "Plazo de depósito (h)", hint: "Después se cancela y reembolsa", step: "1" },
  { key: "pickupWindowHours", label: "Ventana de recolección (h)", hint: "Después se libera el Escrow", step: "1" },
  { key: "qrCheckoutTtlMinutes", label: "Vigencia QR de mesa (min)", hint: "Tiempo que se apartan las cartas", step: "1" },
  { key: "minPayoutPesos", label: "Retiro mínimo (MXN)", hint: "Para solicitudes SPEI", step: "1" },
  { key: "tradeFeePesos", label: "Comisión por intercambio (MXN)", hint: "Fija, se cobra a cada usuario del trade", step: "1" },
];

export function AdminSettingsForm({ settings, updatedAt }: { settings: SettingsValues; updatedAt: string }) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(FIELDS.map((f) => [f.key, String(f.asPercent ? settings[f.key] / 100 : settings[f.key])])),
  );
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, startTransition] = useTransition();

  function save(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await updateSettings({
        usdToMxnRate: Number(values.usdToMxnRate),
        escrowFeeBps: Math.round(Number(values.escrowFeeBps) * 100),
        qrFeeBps: Math.round(Number(values.qrFeeBps) * 100),
        isrWithholdingBps: Math.round(Number(values.isrWithholdingBps) * 100),
        isrWithholdingNoRfcBps: Math.round(Number(values.isrWithholdingNoRfcBps) * 100),
        ivaWithholdingBps: Math.round(Number(values.ivaWithholdingBps) * 100),
        checkoutTtlMinutes: Math.round(Number(values.checkoutTtlMinutes)),
        minTopUpPesos: Number(values.minTopUpPesos),
        depositDeadlineHours: Math.round(Number(values.depositDeadlineHours)),
        pickupWindowHours: Math.round(Number(values.pickupWindowHours)),
        qrCheckoutTtlMinutes: Math.round(Number(values.qrCheckoutTtlMinutes)),
        minPayoutPesos: Number(values.minPayoutPesos),
        tradeFeePesos: Number(values.tradeFeePesos),
      });
      setFeedback(res);
    });
  }

  return (
    <form onSubmit={save}>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {FIELDS.map((f) => (
          <label key={f.key} className={`block ${f.key === "usdToMxnRate" ? "sm:col-span-2 xl:col-span-1" : ""}`}>
            <span className="mb-1 block text-[11px] font-medium text-white/60">{f.label}</span>
            <input
              type="number"
              step={f.step}
              value={values[f.key]}
              onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
              className={`${input} tabular-nums ${f.key === "usdToMxnRate" ? "border-gold/40 text-lg font-semibold" : ""}`}
            />
            <span className="mt-0.5 block text-[10px] text-white/35">{f.hint}</span>
          </label>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className={btn.primary}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          Guardar configuración
        </button>
        <span className="text-[11px] text-white/40">Última actualización: {updatedAt}</span>
      </div>
      {feedback && (
        <p className={`mt-3 flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm ${feedback.ok ? "bg-emerald-400/10 text-emerald-200" : "bg-rose-500/10 text-rose-200"}`}>
          {feedback.ok && <CheckCircle2 className="size-4" />}
          {feedback.message}
        </p>
      )}
    </form>
  );
}
