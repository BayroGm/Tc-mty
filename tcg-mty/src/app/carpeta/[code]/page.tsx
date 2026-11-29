import { Suspense } from "react";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, Clock, ExternalLink } from "lucide-react";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { formatBps, formatMXN } from "@/lib/config";
import { CardImage } from "@/components/CardImage";
import { PageSkeleton, Panel, btn } from "@/components/ui";
import { QrCode } from "@/components/QrCode";
import { AutoRefresh } from "@/components/AutoRefresh";
import { Countdown } from "@/components/Countdown";
import { CancelBinderButton, OpenAsBuyerButton } from "@/components/BinderActions";

export default function QrCheckoutPage(props: PageProps<"/carpeta/[code]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <QrCheckoutView {...props} />
    </Suspense>
  );
}

async function QrCheckoutView({ params }: PageProps<"/carpeta/[code]">) {
  const [{ code }, user, h] = await Promise.all([params, getCurrentUser(), headers()]);
  const checkout = await db.qrCheckout.findUnique({
    where: { code },
    include: { items: { include: { listing: { include: { catalog: true } } } }, seller: true, buyer: true },
  });
  if (!checkout) notFound();
  if (checkout.sellerId !== user.id) {
    return (
      <Panel className="p-6 text-center text-sm text-white/60">
        Este QR pertenece a {checkout.seller.name}.{" "}
        <Link className="text-gold hover:underline" href={`/checkout/${checkout.code}`}>
          Abrir vista de comprador →
        </Link>
      </Panel>
    );
  }

  const now = new Date();
  const status = checkout.status === "OPEN" && checkout.expiresAt <= now ? "EXPIRED" : checkout.status;
  const proto = h.get("x-forwarded-proto") ?? "http";
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const checkoutUrl = `${proto}://${host}/checkout/${checkout.code}`;
  const buyerCandidate = await db.user.findFirst({ where: { role: "BUYER", id: { not: user.id } } });

  return (
    <div className="mx-auto max-w-4xl">
      {status === "OPEN" && <AutoRefresh intervalMs={3000} />}
      <Link href="/carpeta" className="mb-4 inline-flex items-center gap-1.5 text-sm text-white/55 hover:text-white">
        <ArrowLeft className="size-4" /> Mi carpeta
      </Link>

      <div className="grid gap-5 md:grid-cols-[320px_1fr]">
        <Panel className="flex flex-col items-center p-5 text-center">
          {status === "PAID" ? (
            <>
              <CheckCircle2 className="mb-3 size-14 text-emerald-400" />
              <p className="text-xl font-bold">¡Pagado!</p>
              <p className="mt-1 text-sm text-white/55">
                {checkout.buyer?.name} pagó {formatMXN(checkout.subtotalCents)}. Entrega las cartas.
              </p>
              <p className="mt-4 text-sm">
                Recibiste <span className="font-bold text-emerald-300">{formatMXN(checkout.subtotalCents - checkout.feeCents)}</span>
              </p>
            </>
          ) : status === "EXPIRED" ? (
            <div className="py-8">
              <Clock className="mx-auto mb-3 size-12 text-white/30" />
              <p className="font-semibold">QR expirado</p>
              <p className="mt-1 text-sm text-white/50">
                {checkout.status === "EXPIRED" ? "Las cartas ya se liberaron." : "Las cartas se liberarán en la próxima ejecución del cron."}
              </p>
              <Link href="/carpeta" className={`${btn.secondary} mt-4`}>
                Generar uno nuevo
              </Link>
            </div>
          ) : status === "CANCELLED" ? (
            <p className="py-10 text-white/50">QR cancelado</p>
          ) : (
            <>
              <p className="mb-3 text-xs font-semibold tracking-wider text-gold uppercase">Muestra este QR al comprador</p>
              <QrCode value={checkoutUrl} size={230} />
              <p className="mt-3 font-mono text-lg font-bold tracking-wider">{checkout.code}</p>
              <p className="mt-1 text-3xl font-bold tabular-nums">{formatMXN(checkout.subtotalCents)}</p>
              <p className="mt-1 flex items-center gap-1.5 text-xs text-white/45">
                <span className="size-1.5 animate-pulse rounded-full bg-gold" /> Esperando pago · expira en <Countdown to={checkout.expiresAt.toISOString()} />
              </p>
              {buyerCandidate && <OpenAsBuyerButton handle={buyerCandidate.handle} name={buyerCandidate.name} code={checkout.code} />}
              <a href={checkoutUrl} target="_blank" rel="noreferrer" className={`${btn.ghost} mt-1 text-xs`}>
                <ExternalLink className="size-3.5" /> Abrir link en otra pestaña
              </a>
            </>
          )}
        </Panel>

        <Panel className="p-5">
          <p className="mb-3 text-xs font-semibold tracking-wider text-white/40 uppercase">Carrito · {checkout.items.length} cartas</p>
          <ul className="divide-y divide-line">
            {checkout.items.map((i) => (
              <li key={i.id} className="flex items-center gap-3 py-2.5">
                <CardImage src={i.listing.catalog.imageUrl} alt={i.listing.catalog.name} foil={i.listing.finish === "FOIL"} className="w-10 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{i.listing.catalog.name}</p>
                  <p className="text-xs text-white/45">
                    {i.listing.condition} · {i.listing.language} · {i.listing.finish === "FOIL" ? "Foil" : "Normal"} · {i.listing.catalog.setCode}
                  </p>
                </div>
                <p className="text-sm font-semibold tabular-nums">{formatMXN(i.priceCents)}</p>
              </li>
            ))}
          </ul>
          <div className="mt-3 space-y-1 border-t border-line pt-3 text-sm">
            <div className="flex justify-between">
              <span className="text-white/55">Total a pagar por el comprador</span>
              <span className="tabular-nums">{formatMXN(checkout.subtotalCents)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-white/55">Comisión presencial ({formatBps(checkout.feeRateBps)})</span>
              <span className="text-rose-300 tabular-nums">−{formatMXN(checkout.feeCents)}</span>
            </div>
            <div className="flex justify-between font-semibold">
              <span>Recibes</span>
              <span className="text-emerald-300 tabular-nums">{formatMXN(checkout.subtotalCents - checkout.feeCents)}</span>
            </div>
          </div>
          {status === "OPEN" && <CancelBinderButton code={checkout.code} />}
        </Panel>
      </div>
    </div>
  );
}
