import { Suspense } from "react";
import { ArrowDownLeft, ArrowUpRight, Landmark, Lock } from "lucide-react";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { maskClabe } from "@/lib/clabe";
import { formatMXN } from "@/lib/config";
import { PageHeader, PageSkeleton, Panel } from "@/components/ui";
import { StatusBadge } from "@/components/CardBadges";
import { TopUpButtons } from "@/components/TopUpButtons";
import { PayoutForm } from "@/components/PayoutForm";

export default function WalletPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <WalletView />
    </Suspense>
  );
}

const TX_LABEL: Record<string, string> = {
  TOP_UP: "Recarga",
  ESCROW_HOLD: "Escrow",
  ESCROW_REFUND: "Reembolso",
  SALE_PAYOUT: "Venta",
  QR_PURCHASE: "Compra en mesa",
  QR_SALE: "Venta en mesa",
  PAYOUT_HOLD: "Retiro",
  PAYOUT_REVERSAL: "Retiro revertido",
};

async function WalletView() {
  const [user, settings] = await Promise.all([getCurrentUser(), getSettings()]);
  const walletId = user.wallet?.id ?? "";
  const [txs, buyingHeld, sellingPending, payouts] = await Promise.all([
    db.transaction.findMany({ where: { walletId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 50 }),
    db.order.aggregate({ _sum: { amountCents: true }, where: { buyerId: user.id, status: { in: ["ESCROW_HELD", "READY_FOR_PICKUP"] } } }),
    db.order.findMany({ where: { sellerId: user.id, status: { in: ["ESCROW_HELD", "READY_FOR_PICKUP"] } }, select: { amountCents: true, feeCents: true } }),
    db.payoutRequest.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 10 }),
  ]);
  const pendingPayout = sellingPending.reduce((s, o) => s + o.amountCents - o.feeCents, 0);
  const inTransit = payouts.filter((p) => p.status === "REQUESTED").reduce((s, p) => s + p.amountCents, 0);
  const fmt = new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Monterrey" });

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader eyebrow={user.name} title="Wallet" description="Saldo ficticio para pruebas. Cada movimiento queda en un ledger inmutable con saldo antes y después." />

      <div className="relative overflow-hidden rounded-3xl border border-line bg-gradient-to-br from-mana/25 via-panel to-gold/10 p-6">
        <p className="text-xs font-semibold tracking-wider text-white/50 uppercase">Saldo disponible</p>
        <p className="mt-1 text-4xl font-bold tracking-tight tabular-nums sm:text-5xl">{formatMXN(user.wallet?.balanceCents ?? 0)}</p>
        <div className="mt-5 grid grid-cols-3 gap-2 text-sm sm:gap-3">
          <div className="rounded-xl bg-ink/40 p-3">
            <p className="flex items-center gap-1.5 text-xs text-white/50">
              <Lock className="size-3" /> En Escrow
            </p>
            <p className="font-semibold tabular-nums">{formatMXN(buyingHeld._sum.amountCents ?? 0)}</p>
          </div>
          <div className="rounded-xl bg-ink/40 p-3">
            <p className="flex items-center gap-1.5 text-xs text-white/50">
              <ArrowDownLeft className="size-3" /> Por cobrar
            </p>
            <p className="font-semibold tabular-nums">{formatMXN(pendingPayout)}</p>
          </div>
          <div className="rounded-xl bg-ink/40 p-3">
            <p className="flex items-center gap-1.5 text-xs text-white/50">
              <Landmark className="size-3" /> Retiros en proceso
            </p>
            <p className="font-semibold tabular-nums">{formatMXN(inTransit)}</p>
          </div>
        </div>
        <TopUpButtons />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_340px]">
        <Panel className="min-w-0 p-4">
          <p className="mb-2 text-xs font-semibold tracking-wider text-white/40 uppercase">Ledger de movimientos</p>
          {txs.length === 0 ? (
            <p className="py-4 text-sm text-white/45">Sin movimientos.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-sm">
                <thead className="text-left text-[11px] text-white/40">
                  <tr>
                    <th className="pb-2 font-medium">Movimiento</th>
                    <th className="pb-2 text-right font-medium">Antes</th>
                    <th className="pb-2 text-right font-medium">Monto</th>
                    <th className="pb-2 text-right font-medium">Después</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {txs.map((t) => (
                    <tr key={t.id}>
                      <td className="py-2.5 pr-3">
                        <div className="flex items-center gap-2.5">
                          <span className={`grid size-7 shrink-0 place-items-center rounded-full ${t.amountCents >= 0 ? "bg-emerald-400/15 text-emerald-300" : "bg-rose-400/15 text-rose-300"}`}>
                            {t.amountCents >= 0 ? <ArrowDownLeft className="size-3.5" /> : <ArrowUpRight className="size-3.5" />}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-medium">{t.description}</p>
                            <p className="text-[11px] text-white/40">
                              {TX_LABEL[t.type]} · {fmt.format(t.createdAt)}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="text-right text-white/45 tabular-nums">{formatMXN(t.balanceBeforeCents)}</td>
                      <td className={`text-right font-semibold tabular-nums ${t.amountCents >= 0 ? "text-emerald-300" : ""}`}>
                        {t.amountCents >= 0 ? "+" : "−"}
                        {formatMXN(Math.abs(t.amountCents))}
                      </td>
                      <td className="text-right tabular-nums">{formatMXN(t.balanceAfterCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <div className="space-y-4">
          <Panel className="p-4">
            <p className="mb-1 flex items-center gap-1.5 text-sm font-semibold">
              <Landmark className="size-4 text-gold" /> Retirar a mi cuenta (SPEI)
            </p>
            <p className="mb-3 text-xs text-white/50">Mínimo {formatMXN(settings.minPayoutCents)}. El monto se aparta de tu saldo mientras el equipo procesa la transferencia.</p>
            <PayoutForm balanceCents={user.wallet?.balanceCents ?? 0} minPayoutCents={settings.minPayoutCents} defaultHolder={user.name} />
          </Panel>
          {payouts.length > 0 && (
            <Panel className="p-4">
              <p className="mb-2 text-xs font-semibold tracking-wider text-white/40 uppercase">Mis retiros</p>
              <ul className="space-y-2.5">
                {payouts.map((p) => (
                  <li key={p.id} className="text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold tabular-nums">{formatMXN(p.amountCents)}</span>
                      <StatusBadge status={p.status} />
                    </div>
                    <p className="text-[11px] text-white/45">
                      {p.bankName} · {maskClabe(p.clabe)} · {fmt.format(p.createdAt)}
                    </p>
                    {p.speiReference && <p className="text-[11px] text-emerald-300/80">Ref. SPEI {p.speiReference}</p>}
                    {p.rejectionReason && <p className="text-[11px] text-rose-300/80">{p.rejectionReason}</p>}
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}
