import { Suspense } from "react";
import Link from "next/link";
import { ArrowLeftRight, Repeat } from "lucide-react";
import { getCurrentUser } from "@/lib/session";
import { sideOf, tradesForUser } from "@/lib/trades";
import { formatMXN } from "@/lib/config";
import { reputationTier } from "@/lib/reputation";
import { StatusBadge } from "@/components/CardBadges";
import { Countdown } from "@/components/Countdown";
import { EmptyState, PageHeader, PageSkeleton, Panel } from "@/components/ui";

export default function TradesPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Trades />
    </Suspense>
  );
}

type Row = Awaited<ReturnType<typeof tradesForUser>>[number];

async function Trades() {
  const user = await getCurrentUser();
  const trades = await tradesForUser(user.id);
  const now = new Date();
  const actionNeeded = trades.filter((t) => {
    const side = sideOf(t, user.id);
    if ((t.status === "PROPOSED" || t.status === "COUNTERED") && t.turn === side && t.expiresAt > now) return true;
    if (t.status === "AWAITING_DEPOSITS") return side === "INITIATOR" ? !t.initiatorDepositedAt : !t.counterpartyDepositedAt;
    if (t.status === "READY_FOR_SWAP") return side === "INITIATOR" ? !t.initiatorPickedUpAt : !t.counterpartyPickedUpAt;
    return false;
  });
  const actionIds = new Set(actionNeeded.map((t) => t.id));
  const inProgress = trades.filter((t) => !actionIds.has(t.id) && ["PROPOSED", "COUNTERED", "AWAITING_DEPOSITS", "READY_FOR_SWAP"].includes(t.status));
  const history = trades.filter((t) => !actionIds.has(t.id) && !inProgress.includes(t));
  const tier = reputationTier(user.reputation);

  return (
    <div>
      <PageHeader
        eyebrow="Trade + efectivo custodiado"
        title="Intercambios"
        description={
          <>
            Intercambia cartas con otros usuarios y equilibra la diferencia con efectivo que la plataforma custodia hasta que ambos recojan en tienda. Tu reputación:{" "}
            <b className={tier.className}>
              {user.reputation}/100 · {tier.label}
            </b>
            .
          </>
        }
      />
      {trades.length === 0 ? (
        <EmptyState icon={<Repeat className="size-10" />} title="Aún no tienes intercambios">
          Abre la carta de otro usuario en el{" "}
          <Link href="/" className="text-gold hover:underline">
            Marketplace
          </Link>{" "}
          y elige “Proponer intercambio”.
        </EmptyState>
      ) : (
        <div className="space-y-6">
          <Section title="Requieren tu acción" rows={actionNeeded} userId={user.id} empty="Nada pendiente de tu lado." accent />
          <Section title="En curso" rows={inProgress} userId={user.id} empty="Sin intercambios en curso." />
          <Section title="Historial" rows={history} userId={user.id} empty="Sin historial todavía." />
        </div>
      )}
    </div>
  );
}

function hintFor(t: Row, userId: string) {
  const side = sideOf(t, userId);
  switch (t.status) {
    case "PROPOSED":
    case "COUNTERED":
      return t.turn === side ? "Responde la propuesta" : "Esperando respuesta";
    case "AWAITING_DEPOSITS":
      return (side === "INITIATOR" ? t.initiatorDepositedAt : t.counterpartyDepositedAt) ? "Esperando el lote de la otra parte" : "Deposita tu lote en tienda";
    case "READY_FOR_SWAP":
      return (side === "INITIATOR" ? t.initiatorPickedUpAt : t.counterpartyPickedUpAt) ? "Esperando que la otra parte recoja" : "Recoge tu lote";
    case "FAILED":
      return t.failedSide === side ? "No depositaste a tiempo" : "La otra parte no depositó";
    default:
      return "";
  }
}

function Section({ title, rows, userId, empty, accent = false }: { title: string; rows: Row[]; userId: string; empty: string; accent?: boolean }) {
  return (
    <section>
      <p className={`mb-2 text-xs font-semibold tracking-wider uppercase ${accent ? "text-gold" : "text-white/40"}`}>
        {title} · {rows.length}
      </p>
      {rows.length === 0 ? (
        <p className="text-sm text-white/40">{empty}</p>
      ) : (
        <div className="grid gap-2 md:grid-cols-2">
          {rows.map((t) => {
            const side = sideOf(t, userId);
            const other = side === "INITIATOR" ? t.counterparty : t.initiator;
            const mine = t.items.filter((i) => i.side === side);
            const theirs = t.items.filter((i) => i.side !== side);
            const myPay = side === "INITIATOR" ? t.cashDeltaCents : -t.cashDeltaCents;
            const deadline = t.status === "PROPOSED" || t.status === "COUNTERED" ? t.expiresAt : t.status === "AWAITING_DEPOSITS" ? t.depositDueAt : t.status === "READY_FOR_SWAP" ? t.pickupDueAt : null;
            return (
              <Link key={t.id} href={`/intercambios/${t.id}`}>
                <Panel className={`p-4 transition hover:bg-panel-2 ${accent ? "border-gold/30" : ""}`}>
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate font-semibold">Con {other.handle ? `@${other.handle}` : (other.name ?? "Usuario")}</p>
                    <StatusBadge status={t.status} />
                  </div>
                  <p className="mt-1.5 flex items-center gap-2 text-xs text-white/60">
                    <span className="truncate">{mine.map((i) => i.listing.catalog.name).join(", ")}</span>
                    <ArrowLeftRight className="size-3.5 shrink-0 text-gold" />
                    <span className="truncate">{theirs.map((i) => i.listing.catalog.name).join(", ")}</span>
                  </p>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-white/45">
                    <span>
                      {hintFor(t, userId)}
                      {myPay ? ` · ${myPay > 0 ? "pagas" : "recibes"} ${formatMXN(Math.abs(myPay))}` : ""}
                    </span>
                    {deadline && (
                      <span>
                        <Countdown to={deadline.toISOString()} />
                      </span>
                    )}
                  </div>
                </Panel>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
