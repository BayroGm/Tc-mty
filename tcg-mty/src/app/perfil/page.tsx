import { Suspense } from "react";
import { Landmark, Store, UserRound } from "lucide-react";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { maskClabe } from "@/lib/clabe";
import { TAX_REGIMES } from "@/lib/tax";
import { formatBps, formatMXN } from "@/lib/config";
import { PageHeader, PageSkeleton, Panel } from "@/components/ui";
import { StatusBadge } from "@/components/CardBadges";
import { BankAccountsManager, PayoutRequestForm, ProfileForm, SellerActivation } from "@/components/ProfileForms";

export default function ProfilePage(props: PageProps<"/perfil">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Profile {...props} />
    </Suspense>
  );
}

async function Profile({ searchParams }: PageProps<"/perfil">) {
  const [sp, user, settings] = await Promise.all([searchParams, getCurrentUser(), getSettings()]);
  const [accounts, payouts] = await Promise.all([
    db.bankAccount.findMany({ where: { userId: user.id, deletedAt: null }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] }),
    db.payoutRequest.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 10 }),
  ]);
  const fmt = new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Monterrey" });
  const isSeller = user.role !== "BUYER";

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader eyebrow={user.email ?? ""} title="Mi perfil" description="Datos de contacto, información fiscal, cuentas CLABE y retiros." />

      {sp.vendedor && !isSeller && (
        <p className="mb-4 rounded-xl border border-gold/30 bg-gold/10 px-4 py-3 text-sm text-gold">Para publicar o usar la carpeta primero activa tu cuenta de vendedor.</p>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel className="p-5">
          <p className="mb-4 flex items-center gap-2 text-sm font-semibold">
            <UserRound className="size-4 text-gold" /> Datos personales y fiscales
          </p>
          <ProfileForm
            initial={{
              name: user.name ?? "",
              phone: user.phone?.replace(/^\+52/, "") ?? "",
              notifyWhatsApp: user.notifyWhatsApp,
              rfc: user.rfc ?? "",
              taxRegime: user.taxRegime ?? "",
              legalName: user.legalName ?? "",
            }}
            regimes={TAX_REGIMES}
          />
          <p className="mt-3 text-[11px] text-white/40">
            Retención al liberar ventas: ISR {formatBps(settings.isrWithholdingBps)} con RFC · {formatBps(settings.isrWithholdingNoRfcBps)} sin RFC
            {settings.ivaWithholdingBps ? ` · IVA ${formatBps(settings.ivaWithholdingBps)}` : ""}.
          </p>
        </Panel>

        <div className="space-y-5">
          <Panel className="p-5">
            <p className="mb-3 flex items-center gap-2 text-sm font-semibold">
              <Store className="size-4 text-gold" /> Cuenta de vendedor
            </p>
            {isSeller ? (
              <p className="text-sm text-white/65">
                {user.role === "SELLER" ? "Activa" : user.role === "STORE_STAFF" ? `Staff de ${user.store?.name ?? "tienda"}` : "Super Admin"}
                {user.sellerSince ? ` desde ${fmt.format(user.sellerSince)}` : ""}. Comisión por venta en tienda: {formatBps(settings.escrowFeeBps)}; en mesa: {formatBps(settings.qrFeeBps)}.
              </p>
            ) : (
              <SellerActivation escrowFee={formatBps(settings.escrowFeeBps)} depositHours={settings.depositDeadlineHours} />
            )}
          </Panel>

          <Panel className="p-5">
            <p className="mb-3 flex items-center gap-2 text-sm font-semibold">
              <Landmark className="size-4 text-gold" /> Cuentas CLABE
            </p>
            <BankAccountsManager accounts={accounts.map((a) => ({ id: a.id, label: `${a.bankName} · ${maskClabe(a.clabe)}`, holder: a.accountHolder, isDefault: a.isDefault }))} defaultHolder={user.legalName ?? user.name ?? ""} />
          </Panel>
        </div>
      </div>

      <Panel className="mt-5 p-5" >
        <div id="retiros" className="grid gap-6 lg:grid-cols-[320px_1fr]">
          <div>
            <p className="mb-1 text-sm font-semibold">Solicitar retiro (SPEI)</p>
            <p className="mb-3 text-xs text-white/50">
              Saldo disponible {formatMXN(user.wallet?.balanceCents ?? 0)} · mínimo {formatMXN(settings.minPayoutCents)}. El monto se aparta mientras procesamos la transferencia.
            </p>
            <PayoutRequestForm
              balanceCents={user.wallet?.balanceCents ?? 0}
              minPayoutCents={settings.minPayoutCents}
              accounts={accounts.map((a) => ({ id: a.id, label: `${a.bankName} · ${maskClabe(a.clabe)}`, isDefault: a.isDefault }))}
            />
          </div>
          <div className="min-w-0">
            <p className="mb-2 text-xs font-semibold tracking-wider text-white/40 uppercase">Historial de retiros</p>
            {payouts.length === 0 ? (
              <p className="text-sm text-white/45">Aún no has solicitado retiros.</p>
            ) : (
              <ul className="divide-y divide-line">
                {payouts.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                    <span>
                      <span className="font-semibold tabular-nums">{formatMXN(p.amountCents)}</span>
                      <span className="block text-[11px] text-white/45">
                        {p.bankName} · {maskClabe(p.clabe)} · {fmt.format(p.createdAt)}
                      </span>
                      {p.speiReference && <span className="block text-[11px] text-emerald-300/80">Clave de rastreo SPEI: {p.speiReference}</span>}
                      {p.rejectionReason && <span className="block text-[11px] text-rose-300/80">{p.rejectionReason}</span>}
                    </span>
                    <StatusBadge status={p.status} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Panel>
    </div>
  );
}
