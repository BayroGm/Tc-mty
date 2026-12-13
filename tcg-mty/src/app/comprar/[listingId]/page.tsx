import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BellRing, MapPin, PackageX, ShieldCheck } from "lucide-react";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { referenceUsdCents, unlockedListingWhere } from "@/lib/listings";
import { formatMXN, usdCentsToMxnCents } from "@/lib/config";
import { CardImage } from "@/components/CardImage";
import { ConditionBadge, FinishBadge, GameBadge, LanguageBadge } from "@/components/CardBadges";
import { QuickBuyButton } from "@/components/QuickBuyButton";
import { EmptyState, PageSkeleton, Panel, btn } from "@/components/ui";

export default function QuickBuyPage(props: PageProps<"/comprar/[listingId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <QuickBuy {...props} />
    </Suspense>
  );
}

async function QuickBuy({ params }: PageProps<"/comprar/[listingId]">) {
  const [{ listingId }, user, settings] = await Promise.all([params, getCurrentUser(), getSettings()]);
  const listing = await db.listing.findUnique({ where: { id: listingId }, include: { catalog: true, preferredStore: true, seller: true } });
  if (!listing) notFound();
  const available = await db.listing.count({ where: { id: listing.id, status: "ACTIVE", quantity: { gt: 0 }, ...unlockedListingWhere(new Date()) } });
  const ref = referenceUsdCents(listing.catalog, listing.finish);
  const refMxn = ref ? usdCentsToMxnCents(ref, settings.usdToMxnRate) : null;
  const savings = refMxn && refMxn > listing.priceCents ? Math.round(((refMxn - listing.priceCents) / refMxn) * 100) : null;
  const alternatives = available
    ? []
    : await db.listing.findMany({
        where: { catalogId: listing.catalogId, status: "ACTIVE", quantity: { gt: 0 }, sellerId: { not: user.id }, id: { not: listing.id } },
        orderBy: { priceCents: "asc" },
        take: 3,
      });

  return (
    <div className="mx-auto max-w-xl">
      <p className="mb-3 flex items-center gap-1.5 text-xs font-semibold tracking-wider text-gold uppercase">
        <BellRing className="size-3.5" /> Compra rápida desde tu alerta
      </p>
      <Panel className="p-4 sm:p-5">
        <div className="flex gap-4">
          <CardImage src={listing.catalog.imageUrl} alt={listing.catalog.name} foil={listing.finish === "FOIL"} className="w-28 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex flex-wrap gap-1">
              <GameBadge game={listing.catalog.game} />
              <ConditionBadge condition={listing.condition} />
              <FinishBadge finish={listing.finish} game={listing.catalog.game} />
              <LanguageBadge language={listing.language} />
            </div>
            <h1 className="text-xl font-bold">{listing.catalog.name}</h1>
            <p className="text-xs text-white/45">
              {listing.catalog.setName} · {listing.catalog.setCode} #{listing.catalog.collectorNumber}
            </p>
            <p className="mt-3 text-3xl font-bold tabular-nums">{formatMXN(listing.priceCents)}</p>
            {refMxn && (
              <p className="text-xs text-white/50">
                Referencia {formatMXN(refMxn)}
                {savings ? <span className="ml-1 font-semibold text-emerald-300">· {savings}% abajo</span> : null}
              </p>
            )}
            <p className="mt-2 flex items-center gap-1 text-xs text-white/50">
              <MapPin className="size-3.5" /> Entrega en {listing.preferredStore.name} ({listing.preferredStore.zone})
            </p>
          </div>
        </div>
        <div className="mt-5">
          {listing.sellerId === user.id ? (
            <p className="text-sm text-white/55">Esta publicación es tuya.</p>
          ) : available ? (
            <>
              <QuickBuyButton listingId={listing.id} priceCents={listing.priceCents} />
              <p className="mt-3 flex items-center gap-1.5 text-[11px] text-white/45">
                <ShieldCheck className="size-3.5 text-emerald-300" /> Pago en Escrow. Si el vendedor no deposita en {settings.depositDeadlineHours} h, se te reembolsa.
              </p>
            </>
          ) : (
            <EmptyState icon={<PackageX className="size-8" />} title="Alguien más llegó primero">
              Esta copia ya no está disponible.
            </EmptyState>
          )}
        </div>
      </Panel>
      {alternatives.length > 0 && (
        <div className="mt-4 space-y-2">
          <p className="text-xs font-semibold tracking-wider text-white/40 uppercase">Otras copias de esta edición</p>
          {alternatives.map((a) => (
            <Link key={a.id} href={`/comprar/${a.id}`} className="flex items-center justify-between rounded-xl border border-line bg-panel px-4 py-3 text-sm hover:bg-panel-2">
              <span className="flex items-center gap-1.5">
                <ConditionBadge condition={a.condition} />
                <LanguageBadge language={a.language} />
              </span>
              <span className="font-semibold tabular-nums">{formatMXN(a.priceCents)}</span>
            </Link>
          ))}
        </div>
      )}
      <div className="mt-4 flex justify-between">
        <Link href={`/carta/${listing.id}`} className={btn.ghost}>
          Ver detalle completo
        </Link>
        <Link href="/watchlist" className={btn.ghost}>
          Mi Watchlist
        </Link>
      </div>
    </div>
  );
}
