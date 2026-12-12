"use client";

import { useRef, useState, useTransition } from "react";
import { CheckCircle2, Download, FileUp, Loader2, Plus, Save, Send, Upload } from "lucide-react";
import { addStoreBankAccount, requestStorePayout, updateStoreFiscal, updateStoreListing, type StoreResult } from "@/lib/store-actions";
import { validateClabe } from "@/lib/clabe";
import { formatMXN } from "@/lib/config";
import { CardImage } from "@/components/CardImage";
import { ConditionBadge, FinishBadge, LanguageBadge, StatusBadge } from "@/components/CardBadges";
import { btn, input } from "@/components/ui";

function Feedback({ result }: { result: StoreResult | null }) {
  if (!result) return null;
  return <p className={`mt-2 rounded-lg px-3 py-2 text-xs ${result.ok ? "bg-emerald-400/10 text-emerald-200" : "bg-rose-500/10 text-rose-200"}`}>{result.message}</p>;
}

type ImportRow = { line: number; status: string; message: string; cardName?: string; setCode?: string; quantity?: number; priceCents?: number };
type ImportResponse = { dryRun: boolean; summary: { rows: number; ok: number; created: number; updated: number; skipped: number; errors: number }; results: ImportRow[]; error?: string };

const STATUS_STYLE: Record<string, string> = {
  ok: "text-emerald-300",
  created: "text-emerald-300",
  updated: "text-sky-300",
  skipped: "text-white/50",
  error: "text-rose-300",
};

export function StoreCsvImporter({ storeSlug }: { storeSlug: string | null }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<"preview" | "import" | null>(null);
  const qs = storeSlug ? `store=${encodeURIComponent(storeSlug)}&` : "";

  async function send(dryRun: boolean) {
    if (!file) return;
    setError(null);
    setLoading(dryRun ? "preview" : "import");
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch(`/api/store/import-csv?${qs}dryRun=${dryRun ? 1 : 0}`, { method: "POST", body: form });
      const data = (await res.json()) as ImportResponse;
      if (!res.ok) throw new Error(data.error ?? "No se pudo procesar el CSV.");
      setPreview(data);
      if (!dryRun) {
        setFile(null);
        if (fileRef.current) fileRef.current.value = "";
        window.setTimeout(() => window.location.reload(), 1200);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(null);
    }
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-semibold">
          <FileUp className="size-4 text-gold" /> Importar inventario (CSV)
        </p>
        <a href="/api/store/import-csv" className={`${btn.ghost} px-2 py-1 text-xs`}>
          <Download className="size-3.5" /> Plantilla
        </a>
      </div>
      <p className="mb-3 text-xs text-white/50">
        Columnas: game, name, set, collector_number, quantity, condition, language, finish, price_mxn o index_pct, notes. Si la carta no existe en el catálogo la buscamos en Scryfall. Las filas existentes (misma carta, condición, idioma y acabado) se actualizan.
      </p>
      <div className="flex flex-wrap gap-2">
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setPreview(null);
          }}
          className="min-w-0 flex-1 text-xs text-white/70 file:mr-3 file:rounded-lg file:border-0 file:bg-white/[0.08] file:px-3 file:py-2 file:text-xs file:font-semibold file:text-white"
        />
        <button type="button" disabled={!file || loading !== null} onClick={() => send(true)} className={btn.secondary}>
          {loading === "preview" ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
          Validar
        </button>
        <button type="button" disabled={!file || loading !== null || !preview?.dryRun || preview.summary.ok === 0} onClick={() => send(false)} className={btn.primary}>
          {loading === "import" ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
          Importar
        </button>
      </div>
      {error && <p className="mt-2 text-sm text-rose-300">{error}</p>}
      {preview && (
        <div className="mt-4">
          <p className="mb-2 text-xs text-white/60">
            {preview.dryRun ? "Vista previa" : "Resultado"}: {preview.summary.rows} filas ·{" "}
            {preview.dryRun ? `${preview.summary.ok} válidas` : `${preview.summary.created} creadas · ${preview.summary.updated} actualizadas · ${preview.summary.skipped} omitidas`} ·{" "}
            <span className={preview.summary.errors ? "text-rose-300" : ""}>{preview.summary.errors} con error</span>
          </p>
          <div className="max-h-72 overflow-auto rounded-xl border border-line">
            <table className="w-full min-w-[520px] text-xs">
              <thead className="sticky top-0 bg-panel-2 text-left text-white/45">
                <tr>
                  <th className="px-2 py-1.5 font-medium">Fila</th>
                  <th className="px-2 py-1.5 font-medium">Carta</th>
                  <th className="px-2 py-1.5 text-right font-medium">Cant.</th>
                  <th className="px-2 py-1.5 text-right font-medium">Precio</th>
                  <th className="px-2 py-1.5 font-medium">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {preview.results.map((r) => (
                  <tr key={r.line}>
                    <td className="px-2 py-1.5 text-white/45 tabular-nums">{r.line}</td>
                    <td className="px-2 py-1.5">
                      {r.cardName ?? "—"} {r.setCode && <span className="text-white/40">({r.setCode})</span>}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{r.quantity ?? ""}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{r.priceCents !== undefined ? formatMXN(r.priceCents) : ""}</td>
                    <td className={`px-2 py-1.5 ${STATUS_STYLE[r.status] ?? ""}`}>{r.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export function StoreInventoryRow({
  storeSlug,
  listing,
}: {
  storeSlug: string | null;
  listing: { id: string; name: string; setCode: string; imageUrl: string; condition: string; language: string; finish: string; quantity: number; priceCents: number; indexed: boolean; status: string };
}) {
  const [price, setPrice] = useState(String(listing.priceCents / 100));
  const [quantity, setQuantity] = useState(String(listing.quantity));
  const [active, setActive] = useState(listing.status === "ACTIVE");
  const [result, setResult] = useState<StoreResult | null>(null);
  const [pending, startTransition] = useTransition();
  const dirty = price !== String(listing.priceCents / 100) || quantity !== String(listing.quantity) || active !== (listing.status === "ACTIVE");

  return (
    <div className="flex flex-wrap items-center gap-3 py-2.5">
      <CardImage src={listing.imageUrl} alt={listing.name} foil={listing.finish === "FOIL"} className="w-9 shrink-0" />
      <div className="min-w-40 flex-1">
        <p className="truncate text-sm font-medium">{listing.name}</p>
        <div className="mt-0.5 flex flex-wrap items-center gap-1">
          <span className="text-[10px] text-white/45">{listing.setCode}</span>
          <ConditionBadge condition={listing.condition} />
          <FinishBadge finish={listing.finish} />
          <LanguageBadge language={listing.language} />
          <StatusBadge status={listing.status === "ACTIVE" ? "OPEN" : listing.status === "SOLD" ? "EXPIRED" : "CANCELLED"} />
        </div>
      </div>
      <label className="flex items-center gap-1 text-xs text-white/50">
        $
        <input value={price} disabled={listing.indexed} onChange={(e) => setPrice(e.target.value)} type="number" min={5} step="1" className={`${input} w-24 py-1 text-xs tabular-nums`} title={listing.indexed ? "Precio indexado a USD" : undefined} />
      </label>
      <input value={quantity} onChange={(e) => setQuantity(e.target.value)} type="number" min={0} max={999} className={`${input} w-16 py-1 text-xs tabular-nums`} aria-label="Cantidad" />
      <label className="flex items-center gap-1.5 text-xs text-white/60">
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="size-3.5 accent-amber-400" /> Activa
      </label>
      <button
        type="button"
        disabled={!dirty || pending}
        onClick={() => startTransition(async () => setResult(await updateStoreListing(storeSlug, listing.id, { pricePesos: Number(price), quantity: Number(quantity), active })))}
        className={`${btn.secondary} px-2.5 py-1 text-xs`}
      >
        {pending ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
      </button>
      {result && !result.ok && <p className="w-full text-[11px] text-rose-300">{result.message}</p>}
    </div>
  );
}

export function StoreFiscalForm({ storeSlug, initial, regimes }: { storeSlug: string | null; initial: { rfc: string; taxRegime: string; legalName: string }; regimes: Record<string, string> }) {
  const [values, setValues] = useState(initial);
  const [result, setResult] = useState<StoreResult | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => setResult(await updateStoreFiscal(storeSlug, values)));
      }}
      className="space-y-2"
    >
      <input value={values.rfc} onChange={(e) => setValues((v) => ({ ...v, rfc: e.target.value.toUpperCase().slice(0, 13) }))} placeholder="RFC" className={`${input} font-mono uppercase`} />
      <select value={values.taxRegime} onChange={(e) => setValues((v) => ({ ...v, taxRegime: e.target.value }))} className={input}>
        <option value="">Régimen fiscal…</option>
        {Object.entries(regimes).map(([code, label]) => (
          <option key={code} value={code}>
            {code} · {label}
          </option>
        ))}
      </select>
      <input value={values.legalName} onChange={(e) => setValues((v) => ({ ...v, legalName: e.target.value }))} placeholder="Razón social" className={input} />
      <Feedback result={result} />
      <button type="submit" disabled={pending} className={`${btn.secondary} w-full`}>
        {pending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
        Guardar datos fiscales
      </button>
    </form>
  );
}

export function StoreBankForm({ storeSlug, accounts }: { storeSlug: string | null; accounts: { id: string; label: string }[] }) {
  const [clabe, setClabe] = useState("");
  const [holder, setHolder] = useState("");
  const [result, setResult] = useState<StoreResult | null>(null);
  const [pending, startTransition] = useTransition();
  const digits = clabe.replace(/\D/g, "");
  const check = digits.length === 18 ? validateClabe(digits) : null;
  return (
    <div className="space-y-2">
      {accounts.map((a) => (
        <p key={a.id} className="rounded-lg border border-line px-3 py-2 text-xs">
          {a.label}
        </p>
      ))}
      <input value={clabe} onChange={(e) => setClabe(e.target.value.replace(/[^\d\s]/g, "").slice(0, 22))} inputMode="numeric" autoComplete="off" placeholder="CLABE de la tienda" className={`${input} font-mono`} />
      {check && <p className={`text-[11px] ${check.ok ? "text-emerald-300" : "text-rose-300"}`}>{check.ok ? `✓ ${check.bankName}` : check.message}</p>}
      <input value={holder} onChange={(e) => setHolder(e.target.value)} placeholder="Titular (razón social)" className={input} />
      <Feedback result={result} />
      <button
        type="button"
        disabled={pending || !check?.ok || holder.trim().length < 3}
        onClick={() =>
          startTransition(async () => {
            const res = await addStoreBankAccount(storeSlug, { clabe: digits, accountHolder: holder });
            setResult(res);
            if (res.ok) setClabe("");
          })
        }
        className={`${btn.secondary} w-full`}
      >
        {pending ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
        Registrar CLABE
      </button>
    </div>
  );
}

export function StorePayoutForm({ storeSlug, balanceCents, minPayoutCents, accounts }: { storeSlug: string | null; balanceCents: number; minPayoutCents: number; accounts: { id: string; label: string }[] }) {
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [amount, setAmount] = useState("");
  const [result, setResult] = useState<StoreResult | null>(null);
  const [pending, startTransition] = useTransition();
  const cents = Math.round((Number(amount) || 0) * 100);
  return (
    <div className="space-y-2">
      <p className="text-xs text-white/50">Disponible {formatMXN(balanceCents)} · mínimo {formatMXN(minPayoutCents)}</p>
      <select value={accountId} onChange={(e) => setAccountId(e.target.value)} className={input}>
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>
            {a.label}
          </option>
        ))}
      </select>
      <input value={amount} onChange={(e) => setAmount(e.target.value)} type="number" step="0.01" placeholder="Monto MXN" className={`${input} tabular-nums`} />
      <Feedback result={result} />
      <button
        type="button"
        disabled={pending || cents < minPayoutCents || cents > balanceCents}
        onClick={() =>
          startTransition(async () => {
            const res = await requestStorePayout(storeSlug, { bankAccountId: accountId, amountPesos: Number(amount) });
            setResult(res);
            if (res.ok) setAmount("");
          })
        }
        className={`${btn.primary} w-full`}
      >
        {pending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
        Solicitar retiro SPEI
      </button>
    </div>
  );
}
