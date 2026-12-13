"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Crosshair, Loader2, Wallet, X } from "lucide-react";
import { CONDITIONS, CONDITION_LABEL, LANGUAGES, LANGUAGE_LABEL, formatMXN, usdCentsToMxnCents, CONDITION_FACTOR } from "@/lib/config";
import { apiRequest } from "@/lib/api-client";
import { CardPrintingPicker, type PickedPrinting } from "@/components/CardPrintingPicker";
import { btn, input } from "@/components/ui";

type StoreOption = { id: string; name: string; zone: string };

const VALIDITY = [7, 14, 30] as const;

export function BountyCreateModal({
  stores,
  balanceCents,
  rate,
  feeBps,
  minRewardCents,
  signedIn,
}: {
  stores: StoreOption[];
  balanceCents: number;
  rate: number;
  feeBps: number;
  minRewardCents: number;
  signedIn: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [card, setCard] = useState<PickedPrinting | null>(null);
  const [minCondition, setMinCondition] = useState("LP");
  const [language, setLanguage] = useState<string>("");
  const [finish, setFinish] = useState<string>("");
  const [rewardPesos, setRewardPesos] = useState("");
  const [rewardTouched, setRewardTouched] = useState(false);
  const [storeId, setStoreId] = useState(stores[0]?.id ?? "");
  const [validityDays, setValidityDays] = useState<number>(14);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const ref = card ? (finish === "FOIL" ? (card.refPriceFoilUsdCents ?? card.refPriceUsdCents) : (card.refPriceUsdCents ?? card.refPriceFoilUsdCents)) : null;
  const suggestedCents = ref ? Math.max(minRewardCents, usdCentsToMxnCents(Math.round(ref * CONDITION_FACTOR[minCondition] * 1.05), rate)) : null;
  const effectivePesos = !rewardTouched && suggestedCents ? String(suggestedCents / 100) : rewardPesos;
  const rewardCents = Math.round((Number(effectivePesos) || 0) * 100);
  const after = balanceCents - rewardCents;
  const hunterGets = rewardCents - Math.round((rewardCents * feeBps) / 10000);
  const canSubmit = Boolean(card && storeId && rewardCents >= minRewardCents && after >= 0);

  function submit() {
    if (!card) return;
    setError(null);
    startTransition(async () => {
      const res = await apiRequest<{ bounty: { id: string } }>("/api/bounties", {
        body: {
          game: card.game,
          externalId: card.externalId,
          name: card.name,
          minCondition,
          language: language || null,
          finish: finish || null,
          rewardCents,
          storeId,
          validityDays,
          note,
        },
      });
      if (!res.ok) {
        setError(res.message);
        return;
      }
      setOpen(false);
      router.push(`/bounties/${res.data.bounty.id}?creado=1`);
    });
  }

  if (!signedIn) {
    return (
      <a href="/login?callbackUrl=/bounties" className={btn.primary}>
        <Crosshair className="size-4" /> Publicar bounty
      </a>
    );
  }

  const chip = (active: boolean) => `rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${active ? "border-gold/60 bg-gold/15 text-gold" : "border-line text-white/60 hover:text-white"}`;

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={btn.primary}>
        <Crosshair className="size-4" /> Publicar bounty
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-6" onClick={() => setOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Publicar bounty"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-line bg-panel p-5 shadow-2xl sm:rounded-3xl sm:p-6"
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold tracking-wider text-gold uppercase">Se Busca</p>
                <h2 className="text-xl font-bold">Publica lo que estás buscando</h2>
                <p className="mt-1 text-sm text-white/55">La recompensa se retiene de tu Wallet. Si nadie entrega, se te reembolsa completa.</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} className={btn.ghost} aria-label="Cerrar">
                <X className="size-5" />
              </button>
            </div>

            <div className="mb-4 flex items-center justify-between rounded-xl border border-line bg-white/[0.03] px-4 py-3 text-sm">
              <span className="flex items-center gap-2 text-white/60">
                <Wallet className="size-4 text-gold" /> Saldo disponible
              </span>
              <span className="font-semibold tabular-nums">{formatMXN(balanceCents)}</span>
            </div>

            <CardPrintingPicker value={card} onChange={setCard} />

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div>
                <p className="mb-1.5 text-[11px] font-semibold tracking-wider text-white/45 uppercase">Condición mínima</p>
                <div className="flex flex-wrap gap-1.5">
                  {CONDITIONS.map((c) => (
                    <button key={c} type="button" onClick={() => setMinCondition(c)} className={chip(minCondition === c)} title={CONDITION_LABEL[c]}>
                      {c}+
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <p className="mb-1.5 text-[11px] font-semibold tracking-wider text-white/45 uppercase">Idioma</p>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => setLanguage("")} className={chip(language === "")}>
                    Cualquiera
                  </button>
                  {LANGUAGES.map((l) => (
                    <button key={l} type="button" onClick={() => setLanguage(l)} className={chip(language === l)}>
                      {LANGUAGE_LABEL[l]}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <p className="mb-1.5 text-[11px] font-semibold tracking-wider text-white/45 uppercase">Acabado</p>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => setFinish("")} className={chip(finish === "")}>
                    Cualquiera
                  </button>
                  {(card?.finishes ?? ["NORMAL", "FOIL"]).map((f) => (
                    <button key={f} type="button" onClick={() => setFinish(f)} className={chip(finish === f)}>
                      {f === "FOIL" ? "Foil" : "Normal"}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <p className="mb-1.5 text-[11px] font-semibold tracking-wider text-white/45 uppercase">Vigencia</p>
                <div className="flex gap-1.5">
                  {VALIDITY.map((d) => (
                    <button key={d} type="button" onClick={() => setValidityDays(d)} className={chip(validityDays === d)}>
                      {d} días
                    </button>
                  ))}
                </div>
              </div>
              <label className="block">
                <span className="mb-1.5 block text-[11px] font-semibold tracking-wider text-white/45 uppercase">Recompensa (MXN)</span>
                <input
                  type="number"
                  min={minRewardCents / 100}
                  step="10"
                  value={effectivePesos}
                  onChange={(e) => {
                    setRewardTouched(true);
                    setRewardPesos(e.target.value);
                  }}
                  className={`${input} text-lg font-semibold tabular-nums`}
                />
                {suggestedCents && !rewardTouched && <span className="mt-1 block text-[10px] text-white/40">Sugerido según precio de referencia + 5%.</span>}
              </label>
              <label className="block">
                <span className="mb-1.5 block text-[11px] font-semibold tracking-wider text-white/45 uppercase">Tienda de entrega</span>
                <select value={storeId} onChange={(e) => setStoreId(e.target.value)} className={input}>
                  {stores.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} · {s.zone}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block sm:col-span-2">
                <span className="mb-1.5 block text-[11px] font-semibold tracking-wider text-white/45 uppercase">Nota para cazadores (opcional)</span>
                <input value={note} onChange={(e) => setNote(e.target.value.slice(0, 240))} placeholder="Ej. sin firmas, preferible con borde negro" className={input} />
              </label>
            </div>

            <div className="mt-5 grid gap-2 rounded-xl bg-white/[0.03] p-4 text-sm">
              <div className="flex justify-between">
                <span className="text-white/55">Se retiene de tu Wallet</span>
                <span className="font-semibold tabular-nums">{formatMXN(rewardCents)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-white/55">Saldo después</span>
                <span className={`font-semibold tabular-nums ${after < 0 ? "text-rose-300" : ""}`}>{formatMXN(after)}</span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-white/40">El cazador recibe (antes de retenciones)</span>
                <span className="tabular-nums text-white/60">{formatMXN(Math.max(hunterGets, 0))}</span>
              </div>
              {after < 0 && <p className="text-xs text-rose-300">Saldo insuficiente. Recarga tu Wallet o baja la recompensa.</p>}
              {rewardCents > 0 && rewardCents < minRewardCents && <p className="text-xs text-rose-300">La recompensa mínima es {formatMXN(minRewardCents)}.</p>}
            </div>

            {error && <p className="mt-3 rounded-lg bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{error}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className={btn.secondary}>
                Cancelar
              </button>
              <button type="button" onClick={submit} disabled={!canSubmit || pending} className={btn.primary}>
                {pending ? <Loader2 className="size-4 animate-spin" /> : <Crosshair className="size-4" />}
                Retener {formatMXN(rewardCents)} y publicar
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
