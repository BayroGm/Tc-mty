import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlarmClock, ArrowLeft, Check, Clock, Info, MapPin, PartyPopper, ShieldCheck } from "lucide-react";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { formatMXN } from "@/lib/config";
import { qrPayload } from "@/lib/codes";
import { CardImage } from "@/components/CardImage";
import { ConditionBadge, FinishBadge, GameBadge, LanguageBadge, OrderStatusBadge } from "@/components/CardBadges";
import { Countdown } from "@/components/Countdown";
import { PageSkeleton, Panel } from "@/components/ui";
import { QrCode } from "@/components/QrCode";
import { AutoRefresh } from "@/components/AutoRefresh";
import { CancelOrderButton } from "@/components/OrderActions";
import { DisputeEvidenceForm, OrderDisputeForm } from "@/components/OrderDisputeForm";

export default function OrderPage(props: PageProps<"/pedidos/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <OrderDetail {...props} />
    </Suspense>
  );
}

const fmtDate = (d: Date | null) =>
  d ? new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Monterrey" }).format(d) : null;

async function OrderDetail({ params, searchParams }: PageProps<"/pedidos/[id]">) {
  const [{ id }, sp, user] = await Promise.all([params, searchParams, getCurrentUser()]);
  const order = await db.order.findUnique({ where: { id }, include: { listing: { include: { catalog: true } }, store: true, buyer: true, seller: true, disputes: { orderBy: { createdAt: "desc" }, take: 1 } } });
  if (!order) notFound();

  const isBuyer = order.buyerId === user.id;
  const isSeller = order.sellerId === user.id;
  const isOps = user.role === "SUPER_ADMIN" || (user.role === "STORE_STAFF" && user.storeId === order.storeId);
  if (!isBuyer && !isSeller && !isOps) {
    return (
      <Panel className="p-6 text-center text-sm text-white/60">
        Este pedido no te pertenece. Solo el comprador, el vendedor y el staff de la tienda pueden verlo.
      </Panel>
    );
  }

  const open = order.status === "ESCROW_HELD" || order.status === "READY_FOR_PICKUP";
  const payout = order.amountCents - order.feeCents;
  const lootPassExpired = pastDeadline(order.pickupDeadlineAt);
  const canPickup = order.channel === "ONLINE" && !order.pickedUpAt && !lootPassExpired && (order.status === "READY_FOR_PICKUP" || order.releaseReason === "AUTO_EXPIRY");

  const steps = [
    { label: "Pago retenido en Escrow", done: true, at: fmtDate(order.createdAt) },
    { label: `Vendedor deposita en ${order.store?.name ?? "tienda"}`, done: !!order.depositedAt, at: fmtDate(order.depositedAt) },
    { label: "Comprador recoge con QR + PIN", done: Boolean(order.pickedUpAt), at: fmtDate(order.pickedUpAt) },
  ];

  return (
    <div className="mx-auto max-w-4xl">
      {open && <AutoRefresh />}
      <Link href={isSeller ? "/pedidos?tab=ventas" : "/pedidos"} className="mb-4 inline-flex items-center gap-1.5 text-sm text-white/55 hover:text-white">
        <ArrowLeft className="size-4" /> Mis pedidos
      </Link>

      {sp.nueva && (
        <div className="mb-5 flex items-start gap-3 rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-100">
          <PartyPopper className="mt-0.5 size-5 shrink-0" />
          <div>
            <p className="font-semibold">¡Compra protegida creada!</p>
            <p className="text-emerald-100/75">
              Tu dinero ({formatMXN(order.amountCents)}) está retenido en Escrow. El vendedor ya recibió su QR de depósito. Prueba cambiando a <b>Modo Vendedor</b> o <b>Modo Mostrador</b>.
            </p>
          </div>
        </div>
      )}

      <div className="mb-6 flex items-center gap-4">
        <CardImage src={order.listing.catalog.imageUrl} alt={order.listing.catalog.name} foil={order.listing.finish === "FOIL"} className="w-20 shrink-0" />
        <div className="min-w-0">
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <OrderStatusBadge status={order.status} />
            <span className="font-mono text-xs text-white/45">{order.code}</span>
            {order.channel === "IN_PERSON" && <span className="text-xs text-white/45">· Venta en mesa</span>}
          </div>
          <h1 className="truncate text-xl font-bold tracking-tight sm:text-2xl">{order.listing.catalog.name}</h1>
          <div className="mt-1.5 flex flex-wrap gap-1">
            <GameBadge game={order.listing.catalog.game} />
            <ConditionBadge condition={order.listing.condition} />
            <FinishBadge finish={order.listing.finish} game={order.listing.catalog.game} />
            <LanguageBadge language={order.listing.language} />
          </div>
        </div>
        <p className="ml-auto hidden text-2xl font-bold tabular-nums sm:block">{formatMXN(order.amountCents)}</p>
      </div>

      {order.status === "ESCROW_HELD" && order.depositDueAt && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-amber-400/25 bg-amber-400/[0.07] px-4 py-2.5 text-sm text-amber-100">
          <AlarmClock className="size-4 shrink-0" />
          <span>
            Plazo para depositar en tienda: <Countdown to={order.depositDueAt.toISOString()} />. Si vence, el pedido se cancela y se reembolsa al comprador automáticamente.
          </span>
        </div>
      )}
      {order.status === "DISPUTED" && (
        <div className="mb-4 rounded-xl border border-amber-400/30 bg-amber-400/[0.07] px-4 py-3 text-sm text-amber-100">
          <p className="font-semibold">Pedido en disputa · pago congelado en Escrow</p>
          <p className="mt-0.5 text-amber-100/75">El equipo de TCG MTY revisará la evidencia y notificará la resolución. No se entrega ni se libera dinero mientras tanto.</p>
          {order.disputes[0] && (isBuyer || isSeller) && <DisputeEvidenceForm disputeId={order.disputes[0].id} />}
        </div>
      )}
      {order.refundedCents > 0 && order.status === "COMPLETED" && (
        <div className="mb-4 rounded-xl border border-line bg-white/[0.03] px-4 py-2.5 text-sm text-white/70">
          Disputa resuelta con reembolso parcial de {formatMXN(order.refundedCents)} al comprador.
        </div>
      )}
      {order.status === "CANCELLED" && order.cancelReason && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-line bg-white/[0.03] px-4 py-2.5 text-sm text-white/70">
          <Info className="size-4 shrink-0" /> {order.cancelReason}. El Escrow se reembolsó al comprador.
        </div>
      )}
      {order.releaseReason === "AUTO_EXPIRY" && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-sky-400/25 bg-sky-400/[0.07] px-4 py-2.5 text-sm text-sky-100">
          <Info className="size-4 shrink-0" /> Escrow liberado automáticamente al vendedor porque venció el plazo de recolección.{" "}
          {order.pickedUpAt ? "La carta ya fue entregada." : "La carta sigue en custodia de la tienda: el comprador puede recogerla con su QR + PIN."}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-[1fr_300px]">
        <div className="space-y-4">
          {order.channel === "ONLINE" && isBuyer && (
            <Panel className="p-5">
              <p className="mb-1 text-xs font-semibold tracking-wider text-sky-300 uppercase">{order.pickupDeadlineAt ? "Pase QR de Reclamo · Hora de Loot" : "QR de Retiro (Comprador)"}</p>
              {order.pickupDeadlineAt && order.status === "READY_FOR_PICKUP" && (
                <p className="mb-3 rounded-xl border border-gold/30 bg-gold/10 px-3 py-2 text-xs text-gold">
                  Válido solo hoy: recógelo antes de las{" "}
                  {new Intl.DateTimeFormat("es-MX", { timeStyle: "short", timeZone: "America/Monterrey" }).format(order.pickupDeadlineAt)} en {order.store?.name}. Si no, se cancela y te
                  reembolsamos a tu Wallet.
                </p>
              )}
              <p className="mb-4 text-sm text-white/55">
                {order.status === "READY_FOR_PICKUP"
                  ? `Tu carta ya está en ${order.store?.name}. Muestra este QR y di tu PIN en mostrador.`
                  : order.status === "ESCROW_HELD"
                    ? "Se activará cuando el vendedor deposite la carta en tienda."
                    : order.status === "COMPLETED"
                      ? "Entregado. ¡Disfruta tu carta!"
                      : "Pedido cancelado. El dinero regresó a tu Wallet."}
              </p>
              <div className="flex flex-col items-center gap-5 sm:flex-row">
                <QrCode value={qrPayload("PICKUP", order.pickupCode ?? "")} muted={!canPickup} />
                <div className="text-center sm:text-left">
                  <p className="text-xs text-white/45">Código de retiro</p>
                  <p className="font-mono text-lg font-bold tracking-wider">{order.pickupCode}</p>
                  <p className="mt-3 text-xs text-white/45">PIN secreto</p>
                  <p className="font-mono text-4xl font-bold tracking-[0.3em] text-gold">{order.pickupPin}</p>
                  <p className="mt-1 text-[11px] text-white/40">No compartas tu PIN hasta revisar la carta.</p>
                </div>
              </div>
            </Panel>
          )}

          {order.channel === "ONLINE" && isSeller && (
            <Panel className="p-5">
              <p className="mb-1 text-xs font-semibold tracking-wider text-amber-300 uppercase">QR de Depósito (Vendedor)</p>
              <p className="mb-4 text-sm text-white/55">
                {order.status === "ESCROW_HELD"
                  ? `¡Vendiste! Lleva la carta a ${order.store?.name} y muestra este QR en mostrador.`
                  : order.status === "READY_FOR_PICKUP"
                    ? "Depositada. Liberaremos tu pago cuando el comprador la recoja."
                    : order.status === "COMPLETED"
                      ? `Pago liberado a tu Wallet: ${formatMXN(payout)}.`
                      : "Pedido cancelado."}
              </p>
              <div className="flex flex-col items-center gap-5 sm:flex-row">
                <QrCode value={qrPayload("DEPOSIT", order.depositCode ?? "")} muted={order.status !== "ESCROW_HELD"} />
                <div className="text-center sm:text-left">
                  <p className="text-xs text-white/45">Código de depósito</p>
                  <p className="font-mono text-lg font-bold tracking-wider">{order.depositCode}</p>
                  <p className="mt-3 text-xs text-white/45">Comprador</p>
                  <p className="font-semibold">{order.buyer.name}</p>
                </div>
              </div>
            </Panel>
          )}

          {isOps && !isBuyer && !isSeller && (
            <Panel className="p-5 text-sm">
              <p className="mb-2 text-xs font-semibold tracking-wider text-white/40 uppercase">Vista operación</p>
              <p className="text-white/60">
                Depósito: <span className="font-mono text-white">{order.depositCode ?? "—"}</span> · Retiro: <span className="font-mono text-white">{order.pickupCode ?? "—"}</span>
              </p>
              {open && (
                <Link href={`/mostrador?code=${order.status === "ESCROW_HELD" ? order.depositCode : order.pickupCode}`} className="mt-3 inline-block text-gold hover:underline">
                  Procesar en mostrador →
                </Link>
              )}
            </Panel>
          )}

          <Panel className="p-5">
            <p className="mb-4 text-xs font-semibold tracking-wider text-white/40 uppercase">Seguimiento</p>
            <ol className="space-y-4">
              {(order.channel === "IN_PERSON" ? [{ label: "Pagado y entregado en mesa", done: true, at: fmtDate(order.completedAt) }] : steps).map((s, i) => (
                <li key={i} className="flex gap-3">
                  <span className={`grid size-7 shrink-0 place-items-center rounded-full ${s.done ? "bg-emerald-400 text-ink" : "border border-line text-white/40"}`}>
                    {s.done ? <Check className="size-4" strokeWidth={3} /> : <Clock className="size-3.5" />}
                  </span>
                  <div>
                    <p className={`text-sm font-medium ${s.done ? "" : "text-white/50"}`}>{s.label}</p>
                    {s.at && <p className="text-xs text-white/40">{s.at}</p>}
                  </div>
                </li>
              ))}
              {order.status === "CANCELLED" && <li className="text-sm text-rose-300">Pedido cancelado y reembolsado al comprador.</li>}
            </ol>
          </Panel>
        </div>

        <div className="space-y-4">
          {order.store && (
            <Panel className="p-4">
              <p className="mb-2 text-xs font-semibold tracking-wider text-white/40 uppercase">Tienda de entrega</p>
              <p className="flex items-center gap-1.5 font-semibold">
                <MapPin className="size-4 text-gold" /> {order.store.name}
              </p>
              <p className="mt-1 text-xs text-white/55">{order.store.address}</p>
              <p className="mt-1 text-xs text-white/40">{order.store.hours}</p>
            </Panel>
          )}
          <Panel className="p-4 text-sm">
            <p className="mb-2 text-xs font-semibold tracking-wider text-white/40 uppercase">Resumen Escrow</p>
            <div className="space-y-1.5">
              <div className="flex justify-between"><span className="text-white/55">Pagado por {order.buyer.name}</span><span className="tabular-nums">{formatMXN(order.amountCents)}</span></div>
              <div className="flex justify-between"><span className="text-white/55">Comisión TCG MTY ({order.feeRateBps / 100}%)</span><span className="tabular-nums text-rose-300">−{formatMXN(order.feeCents)}</span></div>
              <div className="flex justify-between border-t border-line pt-1.5 font-semibold"><span>{order.seller.name} recibe</span><span className="tabular-nums text-emerald-300">{formatMXN(payout)}</span></div>
            </div>
            <p className="mt-3 flex gap-2 text-[11px] text-white/45">
              <ShieldCheck className="size-3.5 shrink-0 text-emerald-300" /> El dinero se libera solo al validar el PIN del comprador en tienda.
            </p>
          </Panel>
          {order.status === "ESCROW_HELD" && (isBuyer || user.role === "SUPER_ADMIN") && <CancelOrderButton orderId={order.id} />}
          {order.channel === "ONLINE" && isBuyer && (order.status === "ESCROW_HELD" || order.status === "READY_FOR_PICKUP") && <OrderDisputeForm orderId={order.id} />}
        </div>
      </div>
    </div>
  );
}

function pastDeadline(deadline: Date | null) {
  return Boolean(deadline && deadline.getTime() <= Date.now());
}
