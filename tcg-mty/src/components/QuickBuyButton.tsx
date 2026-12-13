"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Zap } from "lucide-react";
import { addToCart } from "@/lib/cart-actions";
import { formatMXN } from "@/lib/config";
import { btn } from "@/components/ui";

/** One tap: put one unit in the cart and jump to checkout. */
export function QuickBuyButton({ listingId, priceCents }: { listingId: string; priceCents: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            const res = await addToCart(listingId, 1);
            if (!res.ok) return setError(res.message);
            router.push("/carrito");
          })
        }
        className={`${btn.primary} w-full py-3 text-base`}
      >
        {pending ? <Loader2 className="size-5 animate-spin" /> : <Zap className="size-5" />} Comprar ahora · {formatMXN(priceCents)}
      </button>
      {error && <p className="mt-2 rounded-lg bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{error}</p>}
    </div>
  );
}
