import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, MapPin, ShieldCheck, Store } from "lucide-react";
import { getOptionalUser } from "@/lib/session";
import { auctionSnapshot } from "@/lib/auctions";
import { formatMXN } from "@/lib/config";
import { CardImage } from "@/components/CardImage";
import { ConditionBadge, FinishBadge, GameBadge, LanguageBadge } from "@/components/CardBadges";
import { LiveAuction } from "@/components/LiveAuction";
import { PageSkeleton, Panel } from "@/components/ui";

export default function AuctionPage(props: PageProps<"/subastas/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AuctionDetail {...props} />
    </Suspense>
  );
}

async function AuctionDetail({ params }: PageProps<"/subastas/[id]">) {
  const [{ id }, user] = await Promise.all([params, getOptionalUser()]);
  const snapshot = await auctionSnapshot(id, user?.id ?? null);
  if (!snapshot) notFound();

  return (
    <div className="mx-auto max-w-5xl">
      <Link href="/subastas" className="mb-4 inline-flex items-center gap-1.5 text-sm text-white/55 hover:text-white">
        <ArrowLeft className="size-4" /> Subastas
      </Link>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">{snapshot.title}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-white/55">
              <span className="inline-flex items-center gap-1">
                {snapshot.seller.official ? <Store className="size-3.5 text-gold" /> : <ShieldCheck className="size-3.5 text-emerald-300" />}
                {snapshot.seller.name}
                {snapshot.seller.official ? " · Tienda oficial" : " · Vendedor verificado"}
              </span>
              <span className="inline-flex items-center gap-1">
                <MapPin className="size-3.5" /> Entrega en {snapshot.store.name}
              </span>
            </p>
            {snapshot.description && <p className="mt-3 text-sm whitespace-pre-line text-white/70">{snapshot.description}</p>}
          </div>

          <div className={`grid gap-3 ${snapshot.items.length > 1 ? "grid-cols-2 sm:grid-cols-3" : "max-w-sm grid-cols-1"}`}>
            {snapshot.items.map((item) => (
              <Panel key={item.listingId} className="p-3">
                <CardImage src={item.imageUrl} alt={item.name} foil={item.finish === "FOIL"} />
                <p className="mt-2 text-sm font-semibold">
                  {item.quantity > 1 ? `${item.quantity}× ` : ""}
                  {item.name}
                </p>
                <p className="text-[11px] text-white/45">
                  {item.setName} ({item.setCode.toUpperCase()}) · lista {formatMXN(item.listUnitPriceCents)}
                </p>
                <div className="mt-2 flex flex-wrap gap-1">
                  <GameBadge game={item.game} />
                  <ConditionBadge condition={item.condition} />
                  <LanguageBadge language={item.language} />
                  <FinishBadge finish={item.finish} game={item.game} />
                </div>
              </Panel>
            ))}
          </div>

          <Panel className="p-4 text-xs leading-relaxed text-white/55">
            <p className="mb-1 font-semibold text-white/75">Cómo funciona</p>
            <p>
              Cada puja debe superar la actual por al menos {formatMXN(snapshot.minIncrementCents)}. Si alguien puja cuando faltan 2 minutos o menos, el cierre se extiende +2 minutos para
              evitar robos de último segundo. Al cerrar, el ganador tiene 24 h para pagar; el dinero queda en Escrow y se libera al vendedor cuando recoges en {snapshot.store.name} con tu QR + PIN.
            </p>
          </Panel>
        </div>

        <LiveAuction initial={snapshot} signedIn={user !== null} walletBalanceCents={user?.wallet?.balanceCents ?? 0} />
      </div>
    </div>
  );
}
