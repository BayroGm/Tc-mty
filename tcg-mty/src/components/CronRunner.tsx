"use client";

import { useState, useTransition } from "react";
import { Loader2, Play } from "lucide-react";
import { runCleanupNow } from "@/lib/admin-actions";
import type { CleanupSummary } from "@/lib/cleanup";
import { btn } from "@/components/ui";

export function CronRunner({ depositHours, pickupHours }: { depositHours: number; pickupHours: number }) {
  const [summary, setSummary] = useState<CleanupSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function run() {
    setError(null);
    startTransition(async () => {
      const res = await runCleanupNow();
      if (res.ok && res.summary) setSummary(res.summary);
      else setError(res.message);
    });
  }

  return (
    <div>
      <ul className="mb-3 space-y-1 text-xs text-white/60">
        <li>• Cancela y reembolsa pedidos sin depósito tras {depositHours} h.</li>
        <li>• Libera el Escrow al vendedor si nadie recoge en {Math.round(pickupHours / 24)} días.</li>
        <li>• Expira QR de mesa vencidos y desbloquea sus cartas.</li>
        <li>• Expira compras sin pago, libera las cartas y devuelve el saldo aplicado.</li>
        <li>• Marca como EXPIRED las ofertas y contraofertas sin respuesta en 24 h.</li>
        <li>• Dispara eventos al NotificationService (in-app, WhatsApp, Push).</li>
      </ul>
      <button type="button" onClick={run} disabled={pending} className={btn.secondary}>
        {pending ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />}
        Ejecutar limpieza ahora
      </button>
      {error && <p className="mt-2 text-sm text-rose-300">{error}</p>}
      {summary && (
        <div className="mt-3 rounded-xl bg-white/[0.03] p-3 text-xs">
          <p>
            <b>{summary.expiredOrders.length}</b> pedidos expirados {summary.expiredOrders.length > 0 && <span className="font-mono text-white/50">({summary.expiredOrders.join(", ")})</span>}
          </p>
          <p>
            <b>{summary.autoReleasedOrders.length}</b> Escrows liberados{" "}
            {summary.autoReleasedOrders.length > 0 && <span className="font-mono text-white/50">({summary.autoReleasedOrders.join(", ")})</span>}
          </p>
          <p>
            <b>{summary.expiredCheckouts.length}</b> QR expirados, <b>{summary.unlockedListings}</b> cartas desbloqueadas
          </p>
          <p>
            <b>{summary.expiredPurchases.length}</b> compras sin pago expiradas · <b>{summary.expiredOffers.length}</b> ofertas expiradas
          </p>
          {summary.errors.length > 0 && <p className="mt-1 text-rose-300">{summary.errors.join(" · ")}</p>}
        </div>
      )}
      <p className="mt-3 text-[10px] text-white/35">
        Producción: programa <span className="font-mono">GET /api/cron/cleanup</span> con <span className="font-mono">Authorization: Bearer $CRON_SECRET</span> (p. ej. cada 15 min).
      </p>
    </div>
  );
}
