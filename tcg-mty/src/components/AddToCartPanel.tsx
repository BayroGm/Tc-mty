"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Loader2, MapPin, ShoppingCart, Zap } from "lucide-react";
import { addToCart } from "@/lib/cart-actions";
import { formatMXN } from "@/lib/config";
import { Panel, btn } from "@/components/ui";

export function AddToCartPanel({
  listingId,
  priceCents,
  available,
  storeName,
  storeZone,
  storeAddress,
  signedIn,
}: {
  listingId: string;
  priceCents: number;
  available: number;
  storeName: string;
  storeZone: string;
  storeAddress: string;
  signedIn: boolean;
}) {
  const router = useRouter();
  const [quantity, setQuantity] = useState(1);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  function add(buyNow: boolean) {
    setMessage(null);
    startTransition(async () => {
      const res = await addToCart(listingId, quantity);
      if (!res.ok) {
        setMessage({ ok: false, text: res.message });
        return;
      }
      if (buyNow) router.push("/carrito");
      else setMessage({ ok: true, text: res.message });
    });
  }

  return (
    <Panel className="p-4 sm:p-5">
      <p className="mb-3 flex items-start gap-2 text-sm">
        <MapPin className="mt-0.5 size-4 shrink-0 text-gold" />
        <span>
          Recoges en <b>{storeName}</b> ({storeZone})<span className="block text-xs text-white/45">{storeAddress}</span>
        </span>
      </p>
      {available > 1 && (
        <label className="mb-3 flex items-center justify-between text-sm">
          <span className="text-white/60">Cantidad</span>
          <select value={quantity} onChange={(e) => setQuantity(Number(e.target.value))} className="rounded-lg border border-line bg-panel-2 px-2 py-1">
            {Array.from({ length: Math.min(available, 20) }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      )}
      <p className="mb-4 flex justify-between text-sm font-semibold">
        <span>Total</span>
        <span className="tabular-nums">{formatMXN(priceCents * quantity)}</span>
      </p>
      {signedIn ? (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => add(false)} disabled={pending} className={btn.secondary}>
            {pending ? <Loader2 className="size-4 animate-spin" /> : <ShoppingCart className="size-4" />}
            Al carrito
          </button>
          <button type="button" onClick={() => add(true)} disabled={pending} className={btn.primary}>
            <Zap className="size-4" /> Comprar ahora
          </button>
        </div>
      ) : (
        <Link href={`/login?callbackUrl=/carta/${listingId}`} className={`${btn.primary} w-full`}>
          Inicia sesión para comprar
        </Link>
      )}
      {message && <p className={`mt-3 text-sm ${message.ok ? "text-emerald-300" : "text-rose-300"}`}>{message.text}</p>}
      {message?.ok && (
        <Link href="/carrito" className="mt-1 inline-block text-xs text-gold hover:underline">
          Ir al carrito →
        </Link>
      )}
      <p className="mt-3 text-center text-[11px] text-white/40">Paga con tarjeta, SPEI, OXXO o tu saldo. El vendedor cobra hasta que recoges con tu PIN.</p>
    </Panel>
  );
}
