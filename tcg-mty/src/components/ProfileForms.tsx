"use client";

import { useState, useTransition } from "react";
import { CheckCircle2, Loader2, Plus, Save, Send, Store, Trash2 } from "lucide-react";
import { addBankAccount, becomeSeller, removeBankAccount, requestPayout, updateProfile, type ProfileResult } from "@/lib/profile-actions";
import { validateClabe } from "@/lib/clabe";
import { formatMXN } from "@/lib/config";
import { btn, input } from "@/components/ui";

function Feedback({ result }: { result: ProfileResult | null }) {
  if (!result) return null;
  return (
    <p className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs ${result.ok ? "bg-emerald-400/10 text-emerald-200" : "bg-rose-500/10 text-rose-200"}`}>
      {result.ok && <CheckCircle2 className="size-3.5" />}
      {result.message}
    </p>
  );
}

export function ProfileForm({
  initial,
  regimes,
}: {
  initial: { name: string; phone: string; notifyWhatsApp: boolean; rfc: string; taxRegime: string; legalName: string };
  regimes: Record<string, string>;
}) {
  const [values, setValues] = useState(initial);
  const [result, setResult] = useState<ProfileResult | null>(null);
  const [pending, startTransition] = useTransition();
  const set = <K extends keyof typeof values>(key: K, value: (typeof values)[K]) => setValues((v) => ({ ...v, [key]: value }));

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setResult(null);
        startTransition(async () => setResult(await updateProfile(values)));
      }}
      className="space-y-3"
    >
      <label className="block">
        <span className="mb-1 block text-[11px] text-white/50">Nombre visible</span>
        <input value={values.name} onChange={(e) => set("name", e.target.value)} className={input} maxLength={60} />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-[11px] text-white/50">Celular (10 dígitos)</span>
          <input value={values.phone} onChange={(e) => set("phone", e.target.value.replace(/[^\d]/g, "").slice(0, 10))} inputMode="tel" className={input} />
        </label>
        <label className="flex items-end gap-2 pb-2.5 text-sm">
          <input type="checkbox" checked={values.notifyWhatsApp} disabled={values.phone.length !== 10} onChange={(e) => set("notifyWhatsApp", e.target.checked)} className="size-4 accent-amber-400" />
          Avisos por WhatsApp
        </label>
      </div>
      <div className="border-t border-line pt-3">
        <p className="mb-2 text-[11px] font-semibold tracking-wider text-white/40 uppercase">Datos fiscales (opcional, recomendado para vendedores)</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-[11px] text-white/50">RFC</span>
            <input value={values.rfc} onChange={(e) => set("rfc", e.target.value.toUpperCase().slice(0, 13))} className={`${input} font-mono uppercase`} autoComplete="off" />
          </label>
          <label className="block">
            <span className="mb-1 block text-[11px] text-white/50">Régimen fiscal</span>
            <select value={values.taxRegime} onChange={(e) => set("taxRegime", e.target.value)} className={input}>
              <option value="">Selecciona…</option>
              {Object.entries(regimes).map(([code, label]) => (
                <option key={code} value={code}>
                  {code} · {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="mt-3 block">
          <span className="mb-1 block text-[11px] text-white/50">Nombre o razón social (como en tu constancia)</span>
          <input value={values.legalName} onChange={(e) => set("legalName", e.target.value)} className={input} maxLength={120} />
        </label>
      </div>
      <Feedback result={result} />
      <button type="submit" disabled={pending} className={btn.primary}>
        {pending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
        Guardar perfil
      </button>
    </form>
  );
}

export function SellerActivation({ escrowFee, depositHours }: { escrowFee: string; depositHours: number }) {
  const [accepted, setAccepted] = useState(false);
  const [result, setResult] = useState<ProfileResult | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <div className="space-y-3 text-sm">
      <ul className="space-y-1 text-xs text-white/60">
        <li>• Comisión de {escrowFee} por venta con entrega en tienda.</li>
        <li>• Debes depositar cada venta en la tienda elegida antes de {depositHours} h o se reembolsa al comprador.</li>
        <li>• Solo publicas cartas auténticas y con la condición real.</li>
        <li>• Aplicamos las retenciones fiscales que marca la ley a ventas por plataformas digitales.</li>
      </ul>
      <label className="flex items-start gap-2 text-xs">
        <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-0.5 size-4 accent-amber-400" />
        Acepto los términos para vendedores de TCG MTY.
      </label>
      <Feedback result={result} />
      <button
        type="button"
        disabled={!accepted || pending}
        onClick={() => startTransition(async () => setResult(await becomeSeller(accepted)))}
        className={btn.primary}
      >
        {pending ? <Loader2 className="size-4 animate-spin" /> : <Store className="size-4" />}
        Activar cuenta de vendedor
      </button>
    </div>
  );
}

export function BankAccountsManager({ accounts, defaultHolder }: { accounts: { id: string; label: string; holder: string; isDefault: boolean }[]; defaultHolder: string }) {
  const [clabe, setClabe] = useState("");
  const [holder, setHolder] = useState(defaultHolder);
  const [result, setResult] = useState<ProfileResult | null>(null);
  const [pending, startTransition] = useTransition();
  const digits = clabe.replace(/\D/g, "");
  const check = digits.length === 18 ? validateClabe(digits) : null;

  return (
    <div className="space-y-3">
      {accounts.length > 0 && (
        <ul className="space-y-2">
          {accounts.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-2 rounded-xl border border-line px-3 py-2 text-sm">
              <span className="min-w-0">
                <span className="block truncate font-medium">
                  {a.label}
                  {a.isDefault && <span className="ml-1.5 rounded bg-gold/15 px-1 text-[9px] font-bold text-gold uppercase">Principal</span>}
                </span>
                <span className="block truncate text-[11px] text-white/45">{a.holder}</span>
              </span>
              <button
                type="button"
                aria-label="Eliminar cuenta"
                disabled={pending}
                onClick={() => startTransition(async () => setResult(await removeBankAccount(a.id)))}
                className="text-white/40 hover:text-rose-300"
              >
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setResult(null);
          startTransition(async () => {
            const res = await addBankAccount({ clabe: digits, accountHolder: holder });
            setResult(res);
            if (res.ok) setClabe("");
          });
        }}
        className="space-y-2"
      >
        <input value={clabe} onChange={(e) => setClabe(e.target.value.replace(/[^\d\s]/g, "").slice(0, 22))} inputMode="numeric" autoComplete="off" placeholder="CLABE de 18 dígitos" className={`${input} font-mono tracking-wider`} />
        {check && <p className={`text-[11px] ${check.ok ? "text-emerald-300" : "text-rose-300"}`}>{check.ok ? `✓ ${check.bankName}` : check.message}</p>}
        <input value={holder} onChange={(e) => setHolder(e.target.value)} placeholder="Titular de la cuenta" className={input} />
        <Feedback result={result} />
        <button type="submit" disabled={pending || !check?.ok || holder.trim().length < 3} className={btn.secondary}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
          Registrar CLABE
        </button>
      </form>
    </div>
  );
}

export function PayoutRequestForm({ balanceCents, minPayoutCents, accounts }: { balanceCents: number; minPayoutCents: number; accounts: { id: string; label: string; isDefault: boolean }[] }) {
  const [accountId, setAccountId] = useState(accounts.find((a) => a.isDefault)?.id ?? accounts[0]?.id ?? "");
  const [amount, setAmount] = useState("");
  const [result, setResult] = useState<ProfileResult | null>(null);
  const [pending, startTransition] = useTransition();
  const cents = Math.round((Number(amount) || 0) * 100);

  if (accounts.length === 0) return <p className="text-xs text-white/50">Registra una cuenta CLABE para poder retirar.</p>;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setResult(null);
        startTransition(async () => {
          const res = await requestPayout({ bankAccountId: accountId, amountPesos: Number(amount) });
          setResult(res);
          if (res.ok) setAmount("");
        });
      }}
      className="space-y-2"
    >
      <select value={accountId} onChange={(e) => setAccountId(e.target.value)} className={input}>
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>
            {a.label}
          </option>
        ))}
      </select>
      <div className="relative">
        <span className="absolute top-1/2 left-3.5 -translate-y-1/2 text-sm text-white/40">$</span>
        <input type="number" step="0.01" min={minPayoutCents / 100} value={amount} onChange={(e) => setAmount(e.target.value)} className={`${input} pl-7 tabular-nums`} />
      </div>
      <button type="button" onClick={() => setAmount(String(balanceCents / 100))} className="text-[11px] text-gold hover:underline">
        Retirar todo ({formatMXN(balanceCents)})
      </button>
      <Feedback result={result} />
      <button type="submit" disabled={pending || cents < minPayoutCents || cents > balanceCents} className={`${btn.primary} w-full`}>
        {pending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
        Solicitar retiro
      </button>
    </form>
  );
}
