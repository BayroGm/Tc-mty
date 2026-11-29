"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Loader2, Lock, MapPin } from "lucide-react";
import { purchaseListing } from "@/lib/actions";
import { formatMXN } from "@/lib/config";
import { Panel, btn } from "@/components/ui";

type StoreOption = { id: string; name: string; zone: string; address: string; hours: string };

export function BuyPanel({
  listingId,
  priceCents,
  balanceCents,
  defaultStoreId,
  stores,
}: {
  listingId: string;
  priceCents: number;
  balanceCents: number;
  defaultStoreId: string;
  stores: StoreOption[];
}) {
  const [storeId, setStoreId] = useState(defaultStoreId);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const insufficient = balanceCents < priceCents;

  function buy() {
    setError(null);
    startTransition(async () => {
      const res = await purchaseListing(listingId, storeId);
      if (res && !res.ok) setError(res.message);
    });
  }

  return (
    <Panel className="p-4 sm:p-5">
      <p className="mb-3 text-xs font-semibold tracking-wider text-white/40 uppercase">1 · Elige tienda de entrega en Monterrey</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {stores.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setStoreId(s.id)}
            className={`rounded-xl border p-3 text-left transition ${storeId === s.id ? "border-gold/60 bg-gold/10" : "border-line bg-white/[0.02] hover:bg-white/[0.05]"}`}
          >
            <p className="flex items-center gap-1.5 text-sm font-semibold">
              <MapPin className={`size-3.5 ${storeId === s.id ? "text-gold" : "text-white/40"}`} />
              {s.name}
              {s.id === defaultStoreId && <span className="rounded bg-white/10 px-1 text-[9px] font-bold text-white/60 uppercase">Preferida</span>}
            </p>
            <p className="mt-0.5 text-[11px] text-white/45">{s.zone} · {s.hours}</p>
          </button>
        ))}
      </div>

      <p className="mt-5 mb-3 text-xs font-semibold tracking-wider text-white/40 uppercase">2 · Paga con tu Wallet (Escrow)</p>
      <div className="space-y-1.5 rounded-xl bg-white/[0.03] p-3 text-sm">
        <div className="flex justify-between">
          <span className="text-white/55">Precio de la carta</span>
          <span className="tabular-nums">{formatMXN(priceCents)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-white/55">Comisión comprador</span>
          <span className="text-emerald-300">Gratis</span>
        </div>
        <div className="flex justify-between border-t border-line pt-1.5 font-semibold">
          <span>Total retenido en Escrow</span>
          <span className="tabular-nums">{formatMXN(priceCents)}</span>
        </div>
        <div className="flex justify-between text-xs">
          <span className="text-white/45">Saldo en Wallet</span>
          <span className={`tabular-nums ${insufficient ? "text-rose-300" : "text-white/60"}`}>{formatMXN(balanceCents)}</span>
        </div>
      </div>

      {error && <p className="mt-3 rounded-lg bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{error}</p>}

      {insufficient ? (
        <Link href="/wallet" className={`${btn.secondary} mt-4 w-full`}>
          Saldo insuficiente · Recargar Wallet
        </Link>
      ) : (
        <button type="button" onClick={buy} disabled={pending} className={`${btn.primary} mt-4 w-full py-3`}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Lock className="size-4" />}
          Comprar con Escrow · {formatMXN(priceCents)}
        </button>
      )}
      <p className="mt-2 text-center text-[11px] text-white/40">Recibirás un QR de retiro + PIN de 4 dígitos para recoger en tienda.</p>
    </Panel>
  );
}
