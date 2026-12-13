"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bell, X } from "lucide-react";
import { PriceAlertForm, type AlertCard } from "@/components/PriceAlertForm";
import { btn } from "@/components/ui";

/** "Crear Alerta de Precio" bell on the card page. */
export function PriceAlertButton({
  card,
  rate,
  signedIn,
  callbackUrl,
  defaults,
}: {
  card: AlertCard;
  rate: number;
  signedIn: boolean;
  callbackUrl: string;
  defaults: { condition: string; finish: string; targetCents: number };
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!signedIn) {
    return (
      <Link href={`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`} className={btn.secondary}>
        <Bell className="size-4" /> Crear Alerta de Precio
      </Link>
    );
  }

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} className={btn.secondary} aria-expanded={open}>
        <Bell className="size-4" /> Crear Alerta de Precio
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-[min(92vw,360px)] rounded-2xl border border-line bg-panel p-4 shadow-2xl shadow-black/60">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div>
              <p className="text-sm font-semibold">Alerta de precio</p>
              <p className="text-[11px] text-white/45">
                {card.name} · {card.setCode}
              </p>
            </div>
            <button type="button" onClick={() => setOpen(false)} className="text-white/50 hover:text-white" aria-label="Cerrar">
              <X className="size-4" />
            </button>
          </div>
          <PriceAlertForm
            card={card}
            rate={rate}
            defaults={{ condition: defaults.condition, language: null, finish: defaults.finish, targetCents: Math.round(defaults.targetCents * 0.9) }}
          />
        </div>
      )}
    </div>
  );
}
