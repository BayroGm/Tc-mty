import { Suspense } from "react";
import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, Landmark, Lock } from "lucide-react";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { paymentsEnabled } from "@/lib/payments/mercadopago";
import { formatMXN } from "@/lib/config";
import { PageHeader, PageSkeleton, Panel } from "@/components/ui";
import { TopUpForm } from "@/components/TopUpForm";

export default function WalletPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <WalletView />
    </Suspense>
  );
}

const TX_LABEL: Record<string, string> = {
  TOP_UP: "Recarga",
  PAYMENT_IN: "Pago Mercado Pago",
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
  const [txs, buyingHeld, sellingPending, inTransit, withheld] = await Promise.all([
    db.transaction.findMany({ where: { walletId }, orderBy: { seq: "desc" }, take: 60 }),
    db.order.aggregate({ _sum: { amountCents: true }, where: { buyerId: user.id, status: { in: ["ESCROW_HELD", "READY_FOR_PICKUP"] } } }),
    db.order.findMany({ where: { sellerId: user.id, status: { in: ["ESCROW_HELD", "READY_FOR_PICKUP"] } }, select: { amountCents: true, feeCents: true } }),
    db.payoutRequest.aggregate({ _sum: { amountCents: true }, where: { userId: user.id, status: "REQUESTED" } }),
    db.transaction.aggregate({ _sum: { taxWithheldCents: true }, where: { walletId } }),
  ]);
  const pendingPayout = sellingPending.reduce((s, o) => s + o.amountCents - o.feeCents, 0);
  const fmt = new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Monterrey" });

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader eyebrow={user.name ?? user.email ?? ""} title="Wallet" description="Cada movimiento queda en un ledger inmutable con saldo antes y después." />

      <div className="relative overflow-hidden rounded-3xl border border-line bg-gradient-to-br from-mana/25 via-panel to-gold/10 p-6">
        <p className="text-xs font-semibold tracking-wider text-white/50 uppercase">Saldo disponible</p>
        <p className="mt-1 text-4xl font-bold tracking-tight tabular-nums sm:text-5xl">{formatMXN(user.wallet?.balanceCents ?? 0)}</p>
        <div className="mt-5 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4 sm:gap-3">
          <Stat icon={<Lock className="size-3" />} label="En Escrow (compras)" value={formatMXN(buyingHeld._sum.amountCents ?? 0)} />
          <Stat icon={<ArrowDownLeft className="size-3" />} label="Por cobrar (ventas)" value={formatMXN(pendingPayout)} />
          <Stat icon={<Landmark className="size-3" />} label="Retiros en proceso" value={formatMXN(inTransit._sum.amountCents ?? 0)} />
          <Stat icon={<Landmark className="size-3" />} label="Retenciones fiscales" value={formatMXN(withheld._sum.taxWithheldCents ?? 0)} />
        </div>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_320px]">
        <Panel className="min-w-0 p-4">
          <p className="mb-2 text-xs font-semibold tracking-wider text-white/40 uppercase">Ledger de movimientos</p>
          {txs.length === 0 ? (
            <p className="py-4 text-sm text-white/45">Sin movimientos todavía.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[540px] text-sm">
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
                              {t.taxWithheldCents > 0 && ` · retención ${formatMXN(t.taxWithheldCents)}`}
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
            <p className="mb-1 text-sm font-semibold">Recargar saldo</p>
            <p className="mb-3 text-xs text-white/50">Con tarjeta, SPEI u OXXO vía Mercado Pago. Úsalo para compras o para pagar en mesa.</p>
            <TopUpForm enabled={paymentsEnabled()} minCents={settings.minTopUpCents} />
          </Panel>
          <Panel className="p-4 text-sm">
            <p className="mb-1 font-semibold">Retirar a tu banco</p>
            <p className="text-xs text-white/50">Registra tu CLABE y solicita el retiro de tu saldo disponible desde tu perfil.</p>
            <Link href="/perfil#retiros" className="mt-3 inline-block text-gold hover:underline">
              Ir a retiros →
            </Link>
          </Panel>
        </div>
      </div>
    </div>
  );
}

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-xl bg-ink/40 p-3">
      <p className="flex items-center gap-1.5 text-[11px] text-white/50">
        {icon} {label}
      </p>
      <p className="font-semibold tabular-nums">{value}</p>
    </div>
  );
}
