import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowLeftRight, CheckCircle2, Circle, Coins, History, MapPin, XCircle } from "lucide-react";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { TRADE_MAX_CASH_CENTS, cashFlow, otherSide, sideOf, tradeForUser, tradeableListings, viewerCodes, type TradeDetail } from "@/lib/trades";
import { formatMXN } from "@/lib/config";
import { CardImage } from "@/components/CardImage";
import { ConditionBadge, FinishBadge, LanguageBadge, StatusBadge } from "@/components/CardBadges";
import { CodeTicket } from "@/components/CodeTicket";
import { Countdown } from "@/components/Countdown";
import { AutoRefresh } from "@/components/AutoRefresh";
import { TradeActions } from "@/components/TradeActions";
import { PageSkeleton, Panel } from "@/components/ui";

export default function TradePage(props: PageProps<"/intercambios/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TradeView {...props} />
    </Suspense>
  );
}

const STEPS = [
  { key: "NEGOTIATION", label: "Negociación", hint: "Propuesta y contraofertas (24 h por turno)" },
  { key: "ACCEPTED", label: "Aceptado", hint: "Cartas bloqueadas y efectivo en custodia" },
  { key: "DEPOSITS", label: "Depósitos", hint: "Ambos lotes validados en tienda (72 h)" },
  { key: "SWAP", label: "Retiro", hint: "Cada quien recoge con QR + PIN" },
  { key: "DONE", label: "Completado", hint: "Efectivo liberado" },
] as const;

function stepFor(status: string) {
  if (status === "COMPLETED") return 4;
  if (status === "READY_FOR_SWAP") return 3;
  if (status === "AWAITING_DEPOSITS") return 1;
  return 0;
}

function name(u: { handle: string | null; name: string | null }) {
  return u.handle ? `@${u.handle}` : (u.name ?? "Usuario");
}

async function TradeView({ params }: PageProps<"/intercambios/[id]">) {
  const [{ id }, user, settings] = await Promise.all([params, getCurrentUser(), getSettings()]);
  const trade = await tradeForUser(id, user.id);
  if (!trade) notFound();
  const side = sideOf(trade, user.id)!;
  const other = side === "INITIATOR" ? trade.counterparty : trade.initiator;
  const codes = viewerCodes(trade, side);
  const negotiating = trade.status === "PROPOSED" || trade.status === "COUNTERED";
  const myTurn = negotiating && trade.turn === side && trade.expiresAt > new Date();
  const flow = cashFlow(trade);
  const myPay = flow ? (flow.payerId === user.id ? flow.amountCents : -flow.amountCents) : 0;
  const step = stepFor(trade.status);
  const bothDeposited = Boolean(trade.initiatorDepositedAt && trade.counterpartyDepositedAt);

  const builder = negotiating
    ? await (async () => {
        const [mine, theirs, stores] = await Promise.all([
          tradeableListings(user.id),
          tradeableListings(other.id),
          db.store.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, zone: true } }),
        ]);
        const pick = (s: "INITIATOR" | "COUNTERPARTY") => Object.fromEntries(trade.items.filter((i) => i.side === s).map((i) => [i.listingId, i.quantity]));
        return {
          mySide: side,
          counterparty: { id: other.id, name: name(other) },
          myListings: mine,
          theirListings: theirs,
          initialMine: pick(side),
          initialTheirs: pick(otherSide(side)),
          initialMyPayCents: myPay,
          stores,
          storeId: trade.storeId,
          feeCents: settings.tradeFeeCents,
          balanceCents: user.wallet?.balanceCents ?? 0,
          maxCashCents: TRADE_MAX_CASH_CENTS,
        };
      })()
    : null;

  return (
    <div>
      {(trade.status === "AWAITING_DEPOSITS" || trade.status === "READY_FOR_SWAP" || negotiating) && <AutoRefresh intervalMs={10000} />}
      <Link href="/intercambios" className="mb-4 inline-flex items-center gap-1.5 text-sm text-white/55 hover:text-white">
        <ArrowLeft className="size-4" /> Intercambios
      </Link>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="mb-1 flex items-center gap-2">
            <StatusBadge status={trade.status} />
            <span className="font-mono text-xs text-white/40">{trade.code}</span>
            {trade.revision > 1 && <span className="text-[11px] text-white/40">versión {trade.revision}</span>}
          </div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Intercambio con {name(other)}</h1>
          <p className="mt-1 flex items-center gap-1 text-sm text-white/55">
            <MapPin className="size-3.5" /> {trade.store.name} · {trade.store.address}
          </p>
        </div>
        {negotiating && (
          <p className="text-sm text-white/55">
            {myTurn ? "Tu turno · " : `Turno de ${name(other)} · `}vence en <Countdown to={trade.expiresAt.toISOString()} className="text-white" />
          </p>
        )}
      </div>

      {trade.status !== "REJECTED" && trade.status !== "CANCELLED" && trade.status !== "EXPIRED" && trade.status !== "FAILED" ? (
        <Panel className="mb-5 p-4">
          <ol className="grid gap-3 sm:grid-cols-5">
            {STEPS.map((s, i) => {
              const done = i < step || (i === 2 && bothDeposited) || trade.status === "COMPLETED";
              const current = i === step && !done;
              return (
                <li key={s.key} className="flex gap-2 sm:flex-col">
                  {done ? <CheckCircle2 className="size-5 shrink-0 text-emerald-300" /> : <Circle className={`size-5 shrink-0 ${current ? "text-gold" : "text-white/20"}`} />}
                  <div>
                    <p className={`text-sm font-semibold ${done || current ? "" : "text-white/40"}`}>{s.label}</p>
                    <p className="text-[11px] text-white/40">{s.hint}</p>
                    {i === 2 && trade.status === "AWAITING_DEPOSITS" && (
                      <p className="mt-1 text-[11px] text-white/60">
                        Tú {codes.deposited ? "✓" : "pendiente"} · {name(other)} {codes.otherDeposited ? "✓" : "pendiente"}
                      </p>
                    )}
                    {i === 3 && (trade.status === "READY_FOR_SWAP" || trade.status === "COMPLETED") && (
                      <p className="mt-1 text-[11px] text-white/60">
                        Tú {codes.pickedUp ? "✓" : "pendiente"} · {name(other)} {codes.otherPickedUp ? "✓" : "pendiente"}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </Panel>
      ) : (
        <Panel className="mb-5 flex items-start gap-2 p-4 text-sm text-white/65">
          <XCircle className="mt-0.5 size-4 shrink-0 text-rose-300" />
          <div>
            <p className="font-semibold text-white">{trade.status === "FAILED" ? "El intercambio no se completó" : trade.status === "REJECTED" ? "Propuesta rechazada" : trade.status === "CANCELLED" ? "Propuesta retirada" : "Propuesta vencida"}</p>
            {trade.closedReason && <p>{trade.closedReason}.</p>}
            {trade.status === "FAILED" &&
              (trade.failedSide === side ? (
                <p className="text-rose-200">No depositaste a tiempo: perdiste la comisión y tu reputación bajó.</p>
              ) : (
                <p>Se reembolsó tu comisión{flow?.payerId === user.id ? " y tu efectivo" : ""}. {codes.deposited ? "Recupera tu lote en tienda con el QR de abajo." : ""}</p>
              ))}
          </div>
        </Panel>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_auto_1fr] lg:items-start">
        <Lot title={side === "INITIATOR" ? "Tú ofreces" : `${name(trade.initiator)} ofrece`} trade={trade} side="INITIATOR" highlight={side === "INITIATOR"} />
        <div className="flex flex-col items-center gap-2 py-2 lg:pt-16">
          <ArrowLeftRight className="size-6 text-gold" />
          {flow && (
            <div className="rounded-xl border border-gold/40 bg-gold/10 px-3 py-2 text-center text-xs">
              <Coins className="mx-auto mb-1 size-4 text-gold" />
              <p className="font-semibold tabular-nums">{formatMXN(flow.amountCents)}</p>
              <p className="text-white/55">{flow.payerId === user.id ? `tú pagas a ${name(other)}` : `${name(other)} te paga`}</p>
            </div>
          )}
        </div>
        <Lot title={side === "COUNTERPARTY" ? "Tú ofreces" : `${name(trade.counterparty)} ofrece`} trade={trade} side="COUNTERPARTY" highlight={side === "COUNTERPARTY"} />
      </div>

      {trade.message && <p className="mt-4 rounded-xl bg-white/[0.04] p-3 text-sm text-white/70">“{trade.message}”</p>}

      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        {trade.status === "AWAITING_DEPOSITS" && !codes.deposited && codes.depositCode && (
          <CodeTicket kind="DEPOSIT" code={codes.depositCode} title="Tu código de depósito" deadline={trade.depositDueAt?.toISOString()} deadlineLabel="Deposita antes de">
            Lleva tu lote completo a {trade.store.name}. Si no depositas a tiempo pierdes la comisión ({formatMXN(trade.feeCents)}) y tu reputación baja.
          </CodeTicket>
        )}
        {trade.status === "AWAITING_DEPOSITS" && codes.deposited && (
          <Panel className="p-4 text-sm text-emerald-100">Tu lote ya está en custodia. Te avisaremos cuando {name(other)} deposite el suyo y se activen los retiros.</Panel>
        )}
        {(trade.status === "READY_FOR_SWAP" || trade.status === "COMPLETED") && codes.pickupCode && !codes.pickedUp && (
          <CodeTicket kind="PICKUP" code={codes.pickupCode} pin={codes.pickupPin} title="Tu QR de retiro" deadline={trade.status === "READY_FOR_SWAP" ? trade.pickupDueAt?.toISOString() : null} deadlineLabel="Recoge antes de">
            Recoge el lote de {name(other)} en {trade.store.name}.
          </CodeTicket>
        )}
        {trade.status === "FAILED" && codes.deposited && codes.pickupCode && !codes.pickedUp && (
          <CodeTicket kind="PICKUP" code={codes.pickupCode} pin={codes.pickupPin} title="Recupera tu lote">
            La tienda te devuelve tus propias cartas con este QR y PIN.
          </CodeTicket>
        )}
        {trade.status === "COMPLETED" && (
          <Panel className="p-4 text-sm text-emerald-200">
            Intercambio completado{flow ? ` · ${flow.payeeId === user.id ? `recibiste ${formatMXN(flow.amountCents)}` : `pagaste ${formatMXN(flow.amountCents)}`}` : ""}. Comisión cobrada: {formatMXN(trade.feeCents)}.
          </Panel>
        )}
      </div>

      {negotiating && builder && (
        <div className="mt-5">
          <TradeActions tradeId={trade.id} revision={trade.revision} canRespond={myTurn} canWithdraw={!myTurn} commitCents={settings.tradeFeeCents + Math.max(myPay, 0)} builder={builder} />
        </div>
      )}

      {trade.revisions.length > 1 && (
        <Panel className="mt-5 p-4">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold tracking-wider text-white/40 uppercase">
            <History className="size-3.5" /> Historial de versiones
          </p>
          <ul className="space-y-1 text-xs text-white/60">
            {trade.revisions.map((r) => {
              const items = r.items as { side: string; quantity: number }[];
              const actor = r.actorSide === side ? "Tú" : name(other);
              return (
                <li key={r.id}>
                  v{r.revision} · {actor}: {items.filter((i) => i.side === "INITIATOR").reduce((s, i) => s + i.quantity, 0)} ↔ {items.filter((i) => i.side === "COUNTERPARTY").reduce((s, i) => s + i.quantity, 0)} cartas
                  {r.cashDeltaCents ? ` · ${formatMXN(Math.abs(r.cashDeltaCents))} ${r.cashDeltaCents > 0 ? "paga el iniciador" : "paga la contraparte"}` : ""} ·{" "}
                  {new Intl.DateTimeFormat("es-MX", { dateStyle: "short", timeStyle: "short", timeZone: "America/Monterrey" }).format(r.createdAt)}
                </li>
              );
            })}
          </ul>
        </Panel>
      )}
    </div>
  );
}

function Lot({ title, trade, side, highlight }: { title: string; trade: TradeDetail; side: "INITIATOR" | "COUNTERPARTY"; highlight: boolean }) {
  const items = trade.items.filter((i) => i.side === side);
  const total = items.reduce((s, i) => s + i.quantity * i.unitPriceCents, 0);
  const deposited = side === "INITIATOR" ? trade.initiatorDepositedAt : trade.counterpartyDepositedAt;
  return (
    <Panel className={`p-4 ${highlight ? "border-gold/30" : ""}`}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="font-semibold">{title}</p>
        <span className="flex items-center gap-2 text-xs text-white/55">
          {deposited && <span className="rounded bg-emerald-400/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">EN TIENDA</span>}
          <span className="tabular-nums">{formatMXN(total)}</span>
        </span>
      </div>
      <ul className="space-y-2">
        {items.map((i) => (
          <li key={i.id} className="flex items-center gap-3">
            <Link href={`/carta/${i.listingId}`} className="w-10 shrink-0">
              <CardImage src={i.listing.catalog.imageUrl} alt={i.listing.catalog.name} foil={i.listing.finish === "FOIL"} />
            </Link>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">
                {i.quantity > 1 ? `${i.quantity}× ` : ""}
                {i.listing.catalog.name}
              </p>
              <div className="mt-0.5 flex flex-wrap items-center gap-1">
                <span className="text-[10px] text-white/40">{i.listing.catalog.setCode}</span>
                <ConditionBadge condition={i.listing.condition} />
                <FinishBadge finish={i.listing.finish} game={i.listing.catalog.game} />
                <LanguageBadge language={i.listing.language} />
              </div>
            </div>
            <span className="text-xs tabular-nums text-white/55">{formatMXN(i.unitPriceCents * i.quantity)}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
