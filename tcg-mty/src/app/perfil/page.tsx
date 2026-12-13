import { Suspense } from "react";
import Link from "next/link";
import { FolderOpen, Landmark, MessageCircle, Settings, Store, Trophy, UserRound } from "lucide-react";
import { badgesFor, recentXp } from "@/lib/xp";
import { XP_EVENT_LABELS, type BadgeName, type XpEventName } from "@/lib/xp-rules";
import { BadgeCatalogue, XpBar } from "@/components/xp/LevelBadges";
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
  const [accounts, payouts, badges, xpLog] = await Promise.all([
    db.bankAccount.findMany({ where: { userId: user.id, deletedAt: null }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] }),
    db.payoutRequest.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 10 }),
    badgesFor(user.id),
    recentXp(user.id, 6),
  ]);
  const owned = badges.map((b) => b.badge as BadgeName);
  const fmt = new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Monterrey" });
  const isSeller = user.role !== "BUYER";

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader eyebrow={user.email ?? ""} title="Mi perfil" description="Datos de contacto, información fiscal, cuentas CLABE y retiros." />

      {sp.vendedor && !isSeller && (
        <p className="mb-4 rounded-xl border border-gold/30 bg-gold/10 px-4 py-3 text-sm text-gold">Para publicar o usar la carpeta primero activa tu cuenta de vendedor.</p>
      )}

      <Panel className="mb-5 scroll-mt-20 p-5" >
        <div id="nivel" className="grid gap-6 lg:grid-cols-[1fr_1fr]">
          <div>
            <p className="mb-3 flex items-center gap-2 text-sm font-semibold">
              <Trophy className="size-4 text-gold" /> Nivel y experiencia
            </p>
            <XpBar xp={user.xp} />
            <p className="mt-3 text-xs text-white/55">
              {user.completedDealsCount} trato{user.completedDealsCount === 1 ? "" : "s"} completado{user.completedDealsCount === 1 ? "" : "s"} · reputación {user.reputation}/100
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {user.handle && (
                <Link href={`/@${user.handle}`} className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs hover:bg-white/[0.05]">
                  <FolderOpen className="size-3.5 text-gold" /> Ver mi carpeta pública
                </Link>
              )}
              <Link href="/perfil/ajustes" className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs hover:bg-white/[0.05]">
                <Settings className="size-3.5 text-gold" /> Usuario público y WhatsApp
              </Link>
            </div>
            <p className="mt-4 mb-2 text-[11px] font-semibold tracking-wider text-white/40 uppercase">XP reciente</p>
            {xpLog.length === 0 ? (
              <p className="text-xs text-white/45">Completa compras, ventas, intercambios o bounties para ganar XP.</p>
            ) : (
              <ul className="divide-y divide-line text-xs">
                {xpLog.map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-2 py-1.5">
                    <span className="text-white/70">
                      {XP_EVENT_LABELS[l.event as XpEventName]}
                      {l.levelAfter > l.levelBefore && <span className="ml-1.5 font-semibold text-gold">→ nivel {l.levelAfter}</span>}
                      <span className="block text-[10px] text-white/40">{fmt.format(l.createdAt)}</span>
                    </span>
                    <span className={`font-semibold tabular-nums ${l.points >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                      {l.points >= 0 ? "+" : ""}
                      {l.points} XP
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div id="insignias" className="scroll-mt-20">
            <p className="mb-3 text-sm font-semibold">Insignias ({owned.length}/4)</p>
            <BadgeCatalogue owned={owned} />
          </div>
        </div>
      </Panel>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel className="p-5">
          <p className="mb-4 flex items-center gap-2 text-sm font-semibold">
            <UserRound className="size-4 text-gold" /> Datos personales y fiscales
          </p>
          <ProfileForm
            initial={{
              name: user.name ?? "",
              rfc: user.rfc ?? "",
              taxRegime: user.taxRegime ?? "",
              legalName: user.legalName ?? "",
            }}
            regimes={TAX_REGIMES}
          />
          <Link href="/perfil/ajustes" className="mt-3 flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-xs hover:bg-white/[0.04]">
            <MessageCircle className="size-4 text-emerald-300" />
            {user.phone && user.phoneVerifiedAt
              ? `WhatsApp verificado · avisos ${user.notifyWhatsApp ? "activos" : "en pausa"}`
              : "Vincula tu WhatsApp (+52) para avisos de depósito, retiro y alertas"}
          </Link>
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
