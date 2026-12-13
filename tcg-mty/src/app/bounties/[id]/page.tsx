import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, Circle, MapPin, ShieldCheck } from "lucide-react";
import { db } from "@/lib/db";
import { getOptionalUser } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { BOUNTY_CLAIM_WINDOW_HOURS, bountyRequirement } from "@/lib/bounties";
import { BOUNTY_ABANDON_PENALTY } from "@/lib/reputation";
import { CONDITION_LABEL, LANGUAGE_LABEL, feeFor, formatMXN } from "@/lib/config";
import { CardImage } from "@/components/CardImage";
import { ConditionBadge, FinishBadge, GameBadge, LanguageBadge, StatusBadge } from "@/components/CardBadges";
import { CodeTicket } from "@/components/CodeTicket";
import { Countdown } from "@/components/Countdown";
import { AutoRefresh } from "@/components/AutoRefresh";
import { CancelBountyButton, ClaimBountyButton, ReleaseClaimButton } from "@/components/BountyActions";
import { PageSkeleton, Panel, btn } from "@/components/ui";

export default function BountyPage(props: PageProps<"/bounties/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <BountyDetail {...props} />
    </Suspense>
  );
}

const STEPS = [
  { key: "OPEN", label: "Publicado", hint: "Recompensa retenida en Escrow" },
  { key: "CLAIMED", label: "Reclamado", hint: `El cazador tiene ${BOUNTY_CLAIM_WINDOW_HOURS} h para depositar` },
  { key: "READY_FOR_PICKUP", label: "Validado en tienda", hint: "Listo para recoger con QR + PIN" },
  { key: "COMPLETED", label: "Entregado", hint: "Recompensa pagada al cazador" },
] as const;

async function BountyDetail({ params, searchParams }: PageProps<"/bounties/[id]">) {
  const [{ id }, sp, user, settings] = await Promise.all([params, searchParams, getOptionalUser(), getSettings()]);
  const b = await db.bounty.findUnique({ where: { id }, include: { catalog: true, store: true, requester: true, hunter: true } });
  if (!b) notFound();
  const storeAccountId = user?.storeId ? (await db.store.findUnique({ where: { id: user.storeId }, select: { accountUserId: true } }))?.accountUserId : null;
  const isRequester = user?.id === b.requesterId;
  const isHunter = Boolean(b.hunterId && (b.hunterId === user?.id || (storeAccountId && b.hunterId === storeAccountId)));
  if (b.status !== "OPEN" && !isRequester && !isHunter && user?.role !== "SUPER_ADMIN") notFound();

  const stepIndex = b.status === "COMPLETED" ? 3 : b.status === "READY_FOR_PICKUP" ? 2 : b.status === "CLAIMED" ? 1 : 0;
  const closed = b.status === "CANCELLED" || b.status === "EXPIRED";
  const fee = b.status === "COMPLETED" ? b.feeCents : feeFor(b.rewardCents, settings.escrowFeeBps);

  return (
    <div>
      {(b.status === "CLAIMED" || b.status === "READY_FOR_PICKUP") && <AutoRefresh intervalMs={10000} />}
      <Link href="/bounties" className="mb-4 inline-flex items-center gap-1.5 text-sm text-white/55 hover:text-white">
        <ArrowLeft className="size-4" /> Bounties
      </Link>
      {sp.creado && (
        <div className="mb-5 flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-200">
          <CheckCircle2 className="size-4" /> Bounty publicado. Retuvimos {formatMXN(b.rewardCents)} de tu Wallet.
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-[minmax(0,280px)_1fr]">
        <div className="mx-auto w-full max-w-[280px]">
          <CardImage src={b.catalog.imageUrl.replace("/normal/", "/large/")} alt={b.catalog.name} foil={b.finish === "FOIL"} className="shadow-2xl shadow-black/60" />
        </div>
        <div className="min-w-0 space-y-4">
          <div>
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              <StatusBadge status={b.status} />
              <GameBadge game={b.catalog.game} />
              <span className="font-mono text-xs text-white/40">{b.code}</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Se Busca: {b.catalog.name}</h1>
            <p className="mt-1 text-sm text-white/55">
              {b.catalog.setName} · {b.catalog.setCode} #{b.catalog.collectorNumber}
            </p>
            <p className="mt-4 text-4xl font-bold tracking-tight text-gold tabular-nums">{formatMXN(b.rewardCents)}</p>
            <p className="mt-1 text-xs text-white/45">
              Requisitos: {bountyRequirement(b)} ({CONDITION_LABEL[b.minCondition]} o mejor{b.language ? `, ${LANGUAGE_LABEL[b.language]}` : ""})
            </p>
            {b.note && <p className="mt-3 rounded-lg bg-white/[0.04] p-3 text-sm text-white/70">“{b.note}”</p>}
          </div>

          {!closed && (
            <Panel className="p-4">
              <ol className="grid gap-3 sm:grid-cols-4">
                {STEPS.map((s, i) => (
                  <li key={s.key} className="flex gap-2 sm:flex-col">
                    {i <= stepIndex ? <CheckCircle2 className="size-5 shrink-0 text-emerald-300" /> : <Circle className="size-5 shrink-0 text-white/20" />}
                    <div>
                      <p className={`text-sm font-semibold ${i <= stepIndex ? "" : "text-white/40"}`}>{s.label}</p>
                      <p className="text-[11px] text-white/40">{s.hint}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </Panel>
          )}
          {closed && (
            <Panel className="p-4 text-sm text-white/60">
              {b.status === "CANCELLED" ? "Bounty cancelado." : "Bounty vencido."} {b.cancelReason ? `${b.cancelReason}. ` : ""}
              {isRequester && "La recompensa se reembolsó a tu Wallet."}
            </Panel>
          )}

          <Panel className="flex items-start gap-3 p-4 text-sm">
            <MapPin className="mt-0.5 size-4 shrink-0 text-gold" />
            <div>
              <p className="font-semibold">{b.store.name}</p>
              <p className="text-xs text-white/50">
                {b.store.address} · {b.store.hours}
              </p>
            </div>
          </Panel>

          {b.status === "OPEN" && (
            <Panel className="p-4">
              <p className="mb-2 text-xs text-white/50">
                Vence en <Countdown to={b.expiresAt.toISOString()} className="text-white" />
              </p>
              {isRequester ? (
                <CancelBountyButton bountyId={b.id} />
              ) : user ? (
                <>
                  <p className="mb-3 text-sm text-white/65">
                    Si tienes esta carta, reclámala: tendrás {BOUNTY_CLAIM_WINDOW_HOURS} h para depositarla en {b.store.name}. Cobrarás {formatMXN(b.rewardCents - fee)} (−{settings.escrowFeeBps / 100}% comisión
                    {", antes de retenciones fiscales"}).
                  </p>
                  <ClaimBountyButton bountyId={b.id} canClaimAsStore={user.role === "STORE_STAFF" && user.storeId === b.storeId} />
                </>
              ) : (
                <Link href={`/login?callbackUrl=/bounties/${b.id}`} className={btn.primary}>
                  Inicia sesión para reclamar
                </Link>
              )}
            </Panel>
          )}

          {b.status === "CLAIMED" && isHunter && b.depositCode && (
            <div className="space-y-2">
              <CodeTicket kind="DEPOSIT" code={b.depositCode} title="Tu código de depósito" deadline={b.depositDueAt?.toISOString()} deadlineLabel="Deposita antes de">
                Lleva la carta a {b.store.name}. El staff verificará que cumpla {bountyRequirement(b)}. Si no depositas a tiempo tu reputación baja 10 puntos.
              </CodeTicket>
              <ReleaseClaimButton bountyId={b.id} penalty={BOUNTY_ABANDON_PENALTY} />
            </div>
          )}
          {b.status === "CLAIMED" && isRequester && (
            <Panel className="p-4 text-sm text-white/65">
              Un cazador reclamó tu bounty y tiene hasta <Countdown to={b.depositDueAt!.toISOString()} className="text-white" /> para depositarlo. Si no lo hace, vuelve a publicarse automáticamente.
            </Panel>
          )}

          {b.status === "READY_FOR_PICKUP" && isRequester && b.pickupCode && (
            <CodeTicket kind="PICKUP" code={b.pickupCode} pin={b.pickupPin} title="Tu QR de retiro" deadline={b.pickupDueAt?.toISOString()} deadlineLabel="Recoge antes de">
              <span className="flex flex-wrap items-center gap-1">
                Validada en tienda:
                {b.deliveredCondition && <ConditionBadge condition={b.deliveredCondition} />}
                {b.deliveredLanguage && <LanguageBadge language={b.deliveredLanguage} />}
                {b.deliveredFinish && <FinishBadge finish={b.deliveredFinish} game={b.catalog.game} />}
              </span>
            </CodeTicket>
          )}
          {b.status === "COMPLETED" && isRequester && !b.pickedUpAt && b.pickupCode && (
            <CodeTicket kind="PICKUP" code={b.pickupCode} pin={b.pickupPin} title="Tu carta sigue en tienda">
              La ventana terminó y la recompensa ya se pagó al cazador, pero aún puedes recoger tu carta con este QR y PIN.
            </CodeTicket>
          )}
          {b.status === "READY_FOR_PICKUP" && isHunter && (
            <Panel className="flex gap-2 p-4 text-sm text-emerald-100">
              <ShieldCheck className="size-4 shrink-0 text-emerald-300" />
              {b.store.name} validó tu carta. Cobras {formatMXN(b.rewardCents - fee)} cuando el solicitante la recoja (o automáticamente al terminar su ventana).
            </Panel>
          )}
          {b.status === "COMPLETED" && isHunter && (
            <Panel className="p-4 text-sm text-emerald-200">
              Recompensa pagada: {formatMXN(b.rewardCents - b.feeCents - b.taxWithheldCents)} (−{formatMXN(b.feeCents)} comisión
              {b.taxWithheldCents ? `, −${formatMXN(b.taxWithheldCents)} retención` : ""}).
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}
