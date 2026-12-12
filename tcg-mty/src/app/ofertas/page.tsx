import { Suspense } from "react";
import Link from "next/link";
import { HandCoins } from "lucide-react";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { formatMXN } from "@/lib/config";
import { CardImage } from "@/components/CardImage";
import { EmptyState, PageHeader, PageSkeleton, Panel } from "@/components/ui";
import { Countdown } from "@/components/Countdown";
import { OfferActions } from "@/components/OfferActions";

export default function OffersPage(props: PageProps<"/ofertas">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Offers {...props} />
    </Suspense>
  );
}

const STATUS_TEXT: Record<string, string> = {
  PENDING: "Esperando respuesta",
  COUNTERED: "Contraoferta",
  ACCEPTED: "Aceptada",
  REJECTED: "Rechazada",
  EXPIRED: "Expirada",
  WITHDRAWN: "Retirada",
};

async function Offers({ searchParams }: PageProps<"/ofertas">) {
  const [sp, user] = await Promise.all([searchParams, getCurrentUser()]);
  const tab = sp.tab === "recibidas" ? "recibidas" : "enviadas";
  const [offers, openReceived, openSent] = await Promise.all([
    db.offer.findMany({
      where: tab === "recibidas" ? { sellerId: user.id } : { buyerId: user.id },
      include: {
        buyer: { select: { name: true, handle: true } },
        seller: { select: { name: true, handle: true } },
        checkout: { include: { payment: true } },
        items: { include: { listing: { include: { catalog: true } } } },
        revisions: { orderBy: { createdAt: "asc" } },
      },
      orderBy: { updatedAt: "desc" },
      take: 60,
    }),
    db.offer.count({ where: { sellerId: user.id, status: { in: ["PENDING", "COUNTERED"] }, turn: "SELLER" } }),
    db.offer.count({ where: { buyerId: user.id, status: { in: ["PENDING", "COUNTERED"] }, turn: "BUYER" } }),
  ]);
  const fmt = new Intl.DateTimeFormat("es-MX", { dateStyle: "short", timeStyle: "short", timeZone: "America/Monterrey" });
  const tabCls = (active: boolean) => `flex-1 rounded-lg px-4 py-2 text-center text-sm font-semibold transition ${active ? "bg-white text-ink" : "text-white/60 hover:text-white"}`;

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader eyebrow="Negociación" title="Ofertas" description="Ofertas y contraofertas por publicaciones de un mismo vendedor. Cada ronda vence en 24 h; al aceptar se aparta el inventario y el pago queda en Escrow." />
      <div className="mb-5 flex max-w-sm rounded-xl border border-line bg-panel p-1">
        <Link href="/ofertas" className={tabCls(tab === "enviadas")}>
          Enviadas {openSent > 0 && <span className="ml-1 rounded-full bg-gold px-1.5 text-[10px] text-ink">{openSent}</span>}
        </Link>
        <Link href="/ofertas?tab=recibidas" className={tabCls(tab === "recibidas")}>
          Recibidas {openReceived > 0 && <span className="ml-1 rounded-full bg-gold px-1.5 text-[10px] text-ink">{openReceived}</span>}
        </Link>
      </div>

      {offers.length === 0 ? (
        <EmptyState icon={<HandCoins className="size-8" />} title={tab === "enviadas" ? "No has enviado ofertas" : "No has recibido ofertas"}>
          {tab === "enviadas" ? "Desde cualquier carta usa “Hacer oferta” para negociar con el vendedor." : "Cuando alguien oferte por tus publicaciones aparecerá aquí."}
        </EmptyState>
      ) : (
        <div className="space-y-3">
          {offers.map((o) => {
            const side = tab === "recibidas" ? "SELLER" : "BUYER";
            const open = o.status === "PENDING" || o.status === "COUNTERED";
            const myTurn = open && o.turn === side;
            const counterpart = side === "SELLER" ? o.buyer : o.seller;
            const discount = Math.round((1 - o.offeredAmountCents / o.listTotalCents) * 100);
            const payable = side === "BUYER" && o.status === "ACCEPTED" && o.checkout?.status === "PENDING_PAYMENT";
            return (
              <Panel key={o.id} className={`p-4 ${myTurn || payable ? "border-gold/40" : ""}`}>
                <div id={o.id} className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs text-white/45">
                      {side === "SELLER" ? "De" : "Para"} @{counterpart.handle ?? counterpart.name} · {fmt.format(o.createdAt)}
                    </p>
                    <p className="mt-0.5 font-semibold">
                      {STATUS_TEXT[o.status]}
                      {open && <span className="font-normal text-white/50"> · {myTurn ? "te toca responder" : "esperando a la otra parte"}</span>}
                      {o.status === "ACCEPTED" && o.checkout && (
                        <span className="font-normal text-white/50"> · {o.checkout.status === "PAID" ? "pagada" : o.checkout.status === "PENDING_PAYMENT" ? "pendiente de pago" : "pago no completado"}</span>
                      )}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-2xl font-bold tabular-nums">{formatMXN(o.offeredAmountCents)}</p>
                    <p className="text-[11px] text-white/45">
                      Lista {formatMXN(o.listTotalCents)} · {discount}% menos
                    </p>
                    {open && (
                      <p className="text-[11px] text-white/45">
                        Vence en <Countdown to={o.expiresAt.toISOString()} />
                      </p>
                    )}
                  </div>
                </div>

                <div className="scrollbar-none mt-3 flex gap-2 overflow-x-auto">
                  {o.items.map((i) => (
                    <Link key={i.id} href={`/carta/${i.listingId}`} className="w-20 shrink-0">
                      <CardImage src={i.listing.catalog.imageUrl} alt={i.listing.catalog.name} foil={i.listing.finish === "FOIL"} />
                      <p className="mt-1 truncate text-[10px] font-medium">
                        {i.quantity}× {i.listing.catalog.name}
                      </p>
                      <p className="text-[10px] text-white/40">{formatMXN(i.listUnitPriceCents)} c/u</p>
                    </Link>
                  ))}
                </div>

                {o.revisions.length > 0 && (
                  <ol className="mt-3 space-y-1 border-t border-line pt-3 text-xs">
                    {o.revisions.map((r) => (
                      <li key={r.id} className="flex flex-wrap gap-x-2 text-white/60">
                        <span className="font-medium text-white/80">{r.actor === side ? "Tú" : r.actor === "BUYER" ? "Comprador" : "Vendedor"}</span>
                        <span className="tabular-nums">{formatMXN(r.amountCents)}</span>
                        {r.message && <span className="text-white/45">“{r.message}”</span>}
                        <span className="text-white/30">{fmt.format(r.createdAt)}</span>
                      </li>
                    ))}
                  </ol>
                )}

                <OfferActions
                  offerId={o.id}
                  side={side}
                  myTurn={myTurn}
                  open={open}
                  payable={payable}
                  amountCents={o.offeredAmountCents}
                  listTotalCents={o.listTotalCents}
                  externalCents={o.checkout?.externalCents ?? 0}
                  checkoutExpiresAt={o.checkout?.expiresAt.toISOString() ?? null}
                />
              </Panel>
            );
          })}
        </div>
      )}
    </div>
  );
}
