"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { CreditCard, Loader2, MapPin, Minus, Plus, ShoppingCart, Trash2, Wallet } from "lucide-react";
import { cancelPendingCheckout, startCheckout, updateCartQuantity } from "@/lib/cart-actions";
import { formatMXN } from "@/lib/config";
import { CardImage } from "@/components/CardImage";
import { ConditionBadge, FinishBadge, GameBadge, LanguageBadge } from "@/components/CardBadges";
import { Countdown } from "@/components/Countdown";
import { EmptyState, Panel, btn } from "@/components/ui";

type Item = {
  id: string;
  listingId: string;
  quantity: number;
  available: number;
  game: string;
  cardName: string;
  setCode: string;
  imageUrl: string;
  condition: string;
  finish: string;
  language: string;
  unitPriceCents: number;
  storeId: string;
  storeName: string;
  storeZone: string;
  sellerName: string;
};

type Pending = { id: string; totalCents: number; paymentId: string | null; initPoint: string | null; expiresAt: string };

export function CartView({ items, balanceCents, paymentsEnabled, pending }: { items: Item[]; balanceCents: number; paymentsEnabled: boolean; pending: Pending[] }) {
  const [useWallet, setUseWallet] = useState(balanceCents > 0);
  const [error, setError] = useState<string | null>(null);
  const [pendingAction, startTransition] = useTransition();

  const groups = useMemo(() => {
    const map = new Map<string, { storeName: string; storeZone: string; items: Item[] }>();
    for (const item of items) {
      const g = map.get(item.storeId) ?? { storeName: item.storeName, storeZone: item.storeZone, items: [] };
      g.items.push(item);
      map.set(item.storeId, g);
    }
    return [...map.entries()];
  }, [items]);

  const unavailable = items.filter((i) => i.available < i.quantity);
  const total = items.reduce((s, i) => s + i.unitPriceCents * i.quantity, 0);
  const walletApplied = useWallet ? Math.min(balanceCents, total) : 0;
  const external = total - walletApplied;
  const canPay = items.length > 0 && unavailable.length === 0 && (external === 0 || paymentsEnabled);

  function setQty(id: string, quantity: number) {
    startTransition(async () => {
      await updateCartQuantity(id, quantity);
    });
  }

  function pay() {
    setError(null);
    startTransition(async () => {
      const res = await startCheckout({ useWallet });
      if (!res.ok) {
        setError(res.message);
        return;
      }
      if (res.redirectUrl) window.location.assign(res.redirectUrl);
    });
  }

  function cancel(id: string) {
    startTransition(async () => {
      const res = await cancelPendingCheckout(id);
      if (!res.ok) setError(res.message);
    });
  }

  return (
    <div className="space-y-4">
      {pending.map((p) => (
        <Panel key={p.id} className="flex flex-wrap items-center gap-3 border-amber-400/30 p-4 text-sm">
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Compra pendiente de pago · {formatMXN(p.totalCents)}</p>
            <p className="text-xs text-white/50">
              Cartas apartadas · expira en <Countdown to={p.expiresAt} />
            </p>
          </div>
          {p.initPoint && (
            <a href={p.initPoint} className={btn.primary}>
              Continuar pago
            </a>
          )}
          {p.paymentId && (
            <Link href={`/pagos/${p.paymentId}`} className={btn.ghost}>
              Ver estado
            </Link>
          )}
          <button type="button" onClick={() => cancel(p.id)} disabled={pendingAction} className={`${btn.ghost} text-rose-300`}>
            Cancelar
          </button>
        </Panel>
      ))}

      {items.length === 0 ? (
        <EmptyState icon={<ShoppingCart className="size-8" />} title="Tu carrito está vacío">
          Explora el Marketplace o importa tu lista de cartas para llenarlo en un clic.
        </EmptyState>
      ) : (
        <>
          {groups.map(([storeId, group]) => (
            <Panel key={storeId} className="p-4">
              <p className="mb-3 flex items-center gap-1.5 text-xs font-semibold tracking-wider text-white/45 uppercase">
                <MapPin className="size-3.5 text-gold" /> Recoges en {group.storeName} · {group.storeZone}
              </p>
              <ul className="divide-y divide-line">
                {group.items.map((i) => (
                  <li key={i.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                    <Link href={`/carta/${i.listingId}`} className="w-12 shrink-0">
                      <CardImage src={i.imageUrl} alt={i.cardName} foil={i.finish === "FOIL"} />
                    </Link>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{i.cardName}</p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        <GameBadge game={i.game} />
                        <ConditionBadge condition={i.condition} />
                        <FinishBadge finish={i.finish} game={i.game} />
                        <LanguageBadge language={i.language} />
                      </div>
                      <p className="mt-1 text-[11px] text-white/40">
                        {i.setCode} · vende @{i.sellerName}
                      </p>
                      {i.available < i.quantity && (
                        <p className="text-[11px] text-rose-300">{i.available === 0 ? "Ya no está disponible" : `Solo quedan ${i.available}`}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-1 rounded-lg border border-line">
                      <button type="button" aria-label="Quitar uno" onClick={() => setQty(i.id, i.quantity - 1)} disabled={pendingAction} className="grid size-7 place-items-center text-white/60 hover:text-white">
                        {i.quantity === 1 ? <Trash2 className="size-3.5" /> : <Minus className="size-3.5" />}
                      </button>
                      <span className="w-5 text-center text-sm tabular-nums">{i.quantity}</span>
                      <button
                        type="button"
                        aria-label="Agregar uno"
                        onClick={() => setQty(i.id, i.quantity + 1)}
                        disabled={pendingAction || i.quantity >= i.available}
                        className="grid size-7 place-items-center text-white/60 hover:text-white disabled:opacity-30"
                      >
                        <Plus className="size-3.5" />
                      </button>
                    </div>
                    <p className="w-20 text-right text-sm font-semibold tabular-nums">{formatMXN(i.unitPriceCents * i.quantity)}</p>
                  </li>
                ))}
              </ul>
            </Panel>
          ))}

          <Panel className="p-4">
            <label className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${balanceCents > 0 ? "cursor-pointer border-line" : "border-line opacity-50"}`}>
              <span className="flex items-center gap-2 text-sm">
                <Wallet className="size-4 text-gold" /> Usar saldo de Wallet ({formatMXN(balanceCents)})
              </span>
              <input type="checkbox" checked={useWallet} disabled={balanceCents === 0} onChange={(e) => setUseWallet(e.target.checked)} className="size-4 accent-amber-400" />
            </label>
            <div className="mt-3 space-y-1 text-sm">
              <div className="flex justify-between">
                <span className="text-white/55">Subtotal</span>
                <span className="tabular-nums">{formatMXN(total)}</span>
              </div>
              {walletApplied > 0 && (
                <div className="flex justify-between">
                  <span className="text-white/55">Saldo Wallet</span>
                  <span className="text-emerald-300 tabular-nums">−{formatMXN(walletApplied)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-line pt-1.5 text-base font-bold">
                <span>{external > 0 ? "A pagar con Mercado Pago" : "Total"}</span>
                <span className="tabular-nums">{formatMXN(external > 0 ? external : total)}</span>
              </div>
            </div>
            {error && <p className="mt-3 rounded-lg bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{error}</p>}
            {!paymentsEnabled && external > 0 && <p className="mt-3 text-xs text-amber-200">Los pagos con tarjeta no están habilitados. Usa tu saldo.</p>}
            <button type="button" onClick={pay} disabled={!canPay || pendingAction} className={`${btn.primary} mt-4 w-full py-3`}>
              {pendingAction ? <Loader2 className="size-4 animate-spin" /> : external > 0 ? <CreditCard className="size-4" /> : <Wallet className="size-4" />}
              {external > 0 ? "Pagar con tarjeta, SPEI u OXXO" : "Pagar con mi saldo"}
            </button>
            <p className="mt-2 text-center text-[11px] text-white/40">El dinero queda en Escrow y solo se libera al vendedor cuando recoges con tu PIN.</p>
          </Panel>
        </>
      )}
    </div>
  );
}
