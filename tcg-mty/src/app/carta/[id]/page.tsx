import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowLeftRight, CheckCircle2, Lock, ShieldCheck, TrendingUp } from "lucide-react";
import { db } from "@/lib/db";
import { getOptionalUser } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { METADATA_LABEL } from "@/lib/catalog";
import { referenceUsdCents } from "@/lib/listings";
import { CONDITION_LABEL, FOIL_LABEL, GAME_LABEL, LANGUAGE_LABEL, feeFor, formatBps, formatMXN, formatUSD } from "@/lib/config";
import { CardImage } from "@/components/CardImage";
import { ConditionBadge, FinishBadge, GameBadge, IndexedBadge, LanguageBadge } from "@/components/CardBadges";
import { Avatar, PageSkeleton, Panel, btn } from "@/components/ui";
import { AddToCartPanel } from "@/components/AddToCartPanel";
import { OfferComposer } from "@/components/OfferComposer";
import { PriceAlertButton } from "@/components/PriceAlertButton";
import { unlockedListingWhere } from "@/lib/listings";

export default function CardPage(props: PageProps<"/carta/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <CardDetail {...props} />
    </Suspense>
  );
}

async function CardDetail({ params, searchParams }: PageProps<"/carta/[id]">) {
  const [{ id }, sp, user, settings] = await Promise.all([params, searchParams, getOptionalUser(), getSettings()]);
  const listing = await db.listing.findUnique({
    where: { id },
    include: {
      catalog: true,
      lockedByCheckout: true,
      seller: { include: { _count: { select: { sales: { where: { status: "COMPLETED" } } } } } },
      preferredStore: true,
    },
  });
  if (!listing) notFound();
  const now = new Date();
  const others = await db.listing.findMany({
      where: { catalog: { game: listing.catalog.game, name: listing.catalog.name }, status: "ACTIVE", id: { not: listing.id } },
      include: { preferredStore: true },
      take: 4,
    });

  const sellerOthers = user && listing.sellerId !== user.id && !listing.officialStoreId
    ? await db.listing.findMany({
        where: { sellerId: listing.sellerId, officialStoreId: null, status: "ACTIVE", quantity: { gt: 0 }, id: { not: listing.id }, ...unlockedListingWhere(new Date()) },
        include: { catalog: true },
        orderBy: { createdAt: "desc" },
        take: 20,
      })
    : [];
  const toOption = (l: { id: string; catalog: { name: string; setCode: string; imageUrl: string }; condition: string; finish: string; priceCents: number; quantity: number }) => ({
    id: l.id,
    name: l.catalog.name,
    setCode: l.catalog.setCode,
    imageUrl: l.catalog.imageUrl,
    condition: l.condition,
    finish: l.finish,
    priceCents: l.priceCents,
    available: l.quantity,
  });

  const card = listing.catalog;
  const locked = listing.lockedByCheckout?.status === "OPEN" && listing.lockedByCheckout.expiresAt > now;
  const available = listing.status === "ACTIVE" && listing.quantity > 0 && !locked;
  const mine = listing.sellerId === user?.id;
  const refUsd = referenceUsdCents(card, listing.finish);
  const metadata = Object.entries((card.metadata ?? {}) as Record<string, string | number | null>).filter(([, v]) => v !== null && v !== "");

  return (
    <div>
      <Link href="/" className="mb-4 inline-flex items-center gap-1.5 text-sm text-white/55 hover:text-white">
        <ArrowLeft className="size-4" /> Marketplace
      </Link>

      {sp.publicada && (
        <div className="mb-5 flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-200">
          <CheckCircle2 className="size-4" /> ¡Publicación creada! Ya aparece en el Marketplace.
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-[minmax(0,340px)_1fr] lg:gap-10">
        <div className="mx-auto w-full max-w-[340px]">
          <CardImage src={card.imageUrl.replace("/normal/", "/large/")} alt={card.name} foil={listing.finish === "FOIL"} className="shadow-2xl shadow-black/60" />
        </div>

        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap gap-1.5">
            <GameBadge game={card.game} />
            <ConditionBadge condition={listing.condition} />
            <FinishBadge finish={listing.finish} game={card.game} />
            <LanguageBadge language={listing.language} />
            <span className="inline-flex items-center rounded-md bg-white/5 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-white/55 capitalize ring-1 ring-white/10 ring-inset">{card.rarity}</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{card.name}</h1>
          <p className="mt-1 text-sm text-white/55">
            {card.setName} · {card.setCode} #{card.collectorNumber}
          </p>

          <div className="mt-5 flex flex-wrap items-end gap-3">
            <p className="text-4xl font-bold tracking-tight tabular-nums">{formatMXN(listing.priceCents)}</p>
            <p className="pb-1.5 text-sm text-white/45">{listing.quantity > 1 ? `${listing.quantity} disponibles` : listing.quantity === 1 ? "1 disponible" : "Vendida"}</p>
          </div>
          {listing.pricingMode === "INDEXED_USD" && refUsd ? (
            <p className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-white/50">
              <IndexedBadge indexPct={listing.indexPct} />
              {formatUSD(refUsd)} referencia × {listing.indexPct}% × ${settings.usdToMxnRate.toFixed(2)} MXN/USD. Se actualiza con el tipo de cambio.
            </p>
          ) : refUsd ? (
            <p className="mt-1.5 text-xs text-white/40">Precio fijo en MXN · Referencia de mercado: {formatUSD(refUsd)} (≈ {formatMXN(Math.round(refUsd * settings.usdToMxnRate))})</p>
          ) : null}

          <div className="mt-4 flex flex-wrap gap-2">
            <PriceAlertButton
              card={{
                game: card.game,
                externalId: card.externalId,
                name: card.name,
                setCode: card.setCode,
                refPriceUsdCents: card.refPriceUsdCents,
                refPriceFoilUsdCents: card.refPriceFoilUsdCents,
                finishes: [...new Set([listing.finish, ...(card.refPriceUsdCents ? (["NORMAL"] as const) : []), ...(card.refPriceFoilUsdCents ? (["FOIL"] as const) : [])])],
              }}
              rate={settings.usdToMxnRate}
              signedIn={Boolean(user)}
              callbackUrl={`/carta/${listing.id}`}
              defaults={{ condition: listing.condition, finish: listing.finish, targetCents: listing.priceCents }}
            />
            {available && !mine && !listing.officialStoreId && (
              <Link href={user ? `/intercambios/nuevo?listing=${listing.id}` : `/login?callbackUrl=${encodeURIComponent(`/intercambios/nuevo?listing=${listing.id}`)}`} className={btn.secondary}>
                <ArrowLeftRight className="size-4" /> Proponer intercambio
              </Link>
            )}
          </div>

          <div className="mt-6 grid gap-4 lg:grid-cols-2">
            <Panel className="p-4">
              <p className="mb-3 text-xs font-semibold tracking-wider text-white/40 uppercase">Detalles</p>
              <dl className="space-y-2 text-sm">
                <Row label="Juego" value={GAME_LABEL[card.game]} />
                <Row label="Condición" value={`${listing.condition} · ${CONDITION_LABEL[listing.condition]}`} />
                <Row label="Acabado" value={listing.finish === "FOIL" ? FOIL_LABEL[card.game] : "Normal"} />
                <Row label="Idioma" value={LANGUAGE_LABEL[listing.language]} />
                {metadata.map(([k, v]) => (
                  <Row key={k} label={METADATA_LABEL[k] ?? k} value={String(v)} />
                ))}
                <Row label="Entrega preferida" value={`${listing.preferredStore.name} (${listing.preferredStore.zone})`} />
              </dl>
              {listing.notes && <p className="mt-3 rounded-lg bg-white/[0.04] p-3 text-sm text-white/70">“{listing.notes}”</p>}
            </Panel>
            <Panel className="p-4">
              <p className="mb-3 text-xs font-semibold tracking-wider text-white/40 uppercase">Vendedor</p>
              <div className="flex items-center gap-3">
                <Avatar name={listing.seller.name ?? listing.seller.handle ?? "V"} color={listing.seller.avatarColor} size={40} />
                <div>
                  <p className="font-semibold">{listing.seller.name ?? `@${listing.seller.handle}`}</p>
                  <p className="text-xs text-white/50">
                    {listing.seller.sellerSince ? `Vende desde ${listing.seller.sellerSince.getFullYear()}` : "Vendedor"} · {listing.seller._count.sales} ventas completadas
                  </p>
                </div>
              </div>
              <div className="mt-4 flex gap-2 rounded-lg bg-emerald-400/[0.07] p-3 text-xs text-emerald-200/90">
                <ShieldCheck className="size-4 shrink-0" />
                Tu pago queda retenido en Escrow. Si el vendedor no deposita en {settings.depositDeadlineHours} h, se te reembolsa automáticamente.
              </div>
            </Panel>
          </div>

          <div className="mt-4">
            {available && !mine ? (
              <AddToCartPanel
                listingId={listing.id}
                priceCents={listing.priceCents}
                available={listing.quantity}
                storeName={listing.preferredStore.name}
                storeZone={listing.preferredStore.zone}
                storeAddress={listing.preferredStore.address}
                signedIn={Boolean(user)}
              />
            ) : null}
            {available && !mine && user && !listing.officialStoreId ? (
              <OfferComposer primary={toOption(listing)} others={sellerOthers.map(toOption)} sellerName={listing.seller.handle ? `@${listing.seller.handle}` : (listing.seller.name ?? "el vendedor")} />
            ) : null}
            {available && !mine ? null : (
              <Panel className="flex gap-2 p-4 text-sm text-white/60">
                {locked ? (
                  <>
                    <Lock className="size-4 shrink-0 text-gold" /> Apartada en un QR de mesa hasta las{" "}
                    {new Intl.DateTimeFormat("es-MX", { timeStyle: "short", timeZone: "America/Monterrey" }).format(listing.lockedByCheckout!.expiresAt)}.
                  </>
                ) : mine ? (
                  <span>
                    Esta es tu publicación. Comisión al vender: {formatBps(settings.escrowFeeBps)} (
                    {formatMXN(feeFor(listing.priceCents, settings.escrowFeeBps))}).
                  </span>
                ) : (
                  "Esta carta ya fue vendida."
                )}
              </Panel>
            )}
          </div>

          {others.length > 0 && (
            <div className="mt-8">
              <p className="mb-3 flex items-center gap-1.5 text-xs font-semibold tracking-wider text-white/40 uppercase">
                <TrendingUp className="size-3.5" /> Otras copias en MTY
              </p>
              <div className="space-y-2">
                {others.map((o) => (
                  <Link key={o.id} href={`/carta/${o.id}`} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-panel px-4 py-3 text-sm hover:bg-panel-2">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <ConditionBadge condition={o.condition} />
                      <FinishBadge finish={o.finish} game={card.game} />
                      <LanguageBadge language={o.language} />
                      <span className="text-white/50">{o.preferredStore.name}</span>
                    </span>
                    <span className="font-semibold tabular-nums">{formatMXN(o.priceCents)}</span>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="shrink-0 text-white/45">{label}</dt>
      <dd className="text-right font-medium">{value}</dd>
    </div>
  );
}
