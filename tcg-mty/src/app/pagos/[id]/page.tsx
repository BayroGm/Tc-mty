import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2, Clock, RotateCcw, XCircle } from "lucide-react";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { processMercadoPagoPayment } from "@/lib/payments/process";
import { formatMXN } from "@/lib/config";
import { PageSkeleton, Panel, btn } from "@/components/ui";
import { AutoRefresh } from "@/components/AutoRefresh";

export default function PaymentStatusPage(props: PageProps<"/pagos/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PaymentStatus {...props} />
    </Suspense>
  );
}

async function PaymentStatus({ params, searchParams }: PageProps<"/pagos/[id]">) {
  const [{ id }, sp, user] = await Promise.all([params, searchParams, getCurrentUser()]);
  let payment = await db.payment.findFirst({ where: { id, userId: user.id }, include: { checkout: true } });
  if (!payment) notFound();

  const returnedPaymentId = typeof sp.payment_id === "string" && /^\d+$/.test(sp.payment_id) ? sp.payment_id : null;
  if (payment.status === "PENDING" && returnedPaymentId) {
    try {
      await processMercadoPagoPayment(returnedPaymentId);
      payment = await db.payment.findUniqueOrThrow({ where: { id }, include: { checkout: true } });
    } catch (error) {
      console.error("[pagos] sync error", error);
    }
  }

  const isTopUp = payment.purpose === "TOP_UP";
  const checkoutClosed = payment.checkout && payment.checkout.status !== "PENDING_PAYMENT" && payment.checkout.status !== "PAID";
  const state =
    payment.status === "APPROVED" ? "approved" : payment.status === "PENDING" && !checkoutClosed ? (payment.externalStatus === "rejected" ? "rejected" : "pending") : "closed";

  return (
    <div className="mx-auto max-w-md pt-6 text-center">
      {state === "pending" && <AutoRefresh intervalMs={4000} />}
      <Panel className="p-6">
        {state === "approved" && <CheckCircle2 className="mx-auto mb-3 size-14 text-emerald-400" />}
        {state === "pending" && <Clock className="mx-auto mb-3 size-14 animate-pulse text-gold" />}
        {state === "rejected" && <XCircle className="mx-auto mb-3 size-14 text-rose-400" />}
        {state === "closed" && <RotateCcw className="mx-auto mb-3 size-14 text-white/40" />}

        <h1 className="text-xl font-bold">
          {state === "approved" && (isTopUp ? "Recarga acreditada" : "¡Pago confirmado!")}
          {state === "pending" && "Esperando confirmación del pago"}
          {state === "rejected" && "El pago fue rechazado"}
          {state === "closed" && (payment.status === "REFUNDED" ? "Pago reembolsado" : "Este pago ya no está activo")}
        </h1>
        <p className="mt-1 text-3xl font-bold tabular-nums">{formatMXN(payment.amountCents)}</p>
        <p className="mt-2 text-sm text-white/55">
          {state === "approved" && (isTopUp ? "El saldo ya está disponible en tu Wallet." : "Tu compra quedó protegida en Escrow. Ya avisamos a los vendedores para que depositen en tienda.")}
          {state === "pending" &&
            (payment.paymentMethod?.startsWith("ticket") || payment.paymentMethod?.startsWith("bank_transfer")
              ? "Completa el pago en OXXO o por SPEI con la referencia que te dio Mercado Pago. Te notificaremos al acreditarse."
              : "Mercado Pago nos avisará en cuanto se acredite. Esta página se actualiza sola.")}
          {state === "rejected" && "Puedes intentar con otro método mientras tus cartas sigan apartadas."}
          {state === "closed" && "Si se te cobró, el reembolso se hace automáticamente a tu método de pago."}
        </p>
        <div className="mt-5 flex flex-col gap-2">
          {(state === "pending" || state === "rejected") && payment.initPoint && (
            <a href={payment.initPoint} className={btn.primary}>
              {state === "rejected" ? "Intentar con otro método" : "Volver a Mercado Pago"}
            </a>
          )}
          <Link href={isTopUp ? "/wallet" : state === "approved" ? "/pedidos" : "/carrito"} className={btn.secondary}>
            {isTopUp ? "Ir a mi Wallet" : state === "approved" ? "Ver mis pedidos" : "Volver al carrito"}
          </Link>
        </div>
      </Panel>
    </div>
  );
}
