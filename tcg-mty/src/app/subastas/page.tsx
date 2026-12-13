import { Suspense } from "react";
import Link from "next/link";
import { Gavel, PlusCircle } from "lucide-react";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { getOptionalUser, hasRole } from "@/lib/session";
import { formatMXN } from "@/lib/config";
import { CardImage } from "@/components/CardImage";
import { Countdown } from "@/components/Countdown";
import { StatusBadge } from "@/components/CardBadges";
import { AutoRefresh } from "@/components/AutoRefresh";
import { EmptyState, PageHeader, PageSkeleton, Panel, btn } from "@/components/ui";

export default function AuctionsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Auctions />
    </Suspense>
  );
}

const include = { store: true, items: { include: { listing: { include: { catalog: true } } } } } as const;

async function Auctions() {
  const user = await getOptionalUser();
  const [live, mine] = await Promise.all([
    db.auction.findMany({ where: { status: { in: ["LIVE", "SCHEDULED"] } }, orderBy: { endsAt: "asc" }, take: 60, include }),
    user
      ? db.auction.findMany({
          where: { OR: [{ sellerId: user.id }, { createdById: user.id }, { winnerId: user.id }, { bids: { some: { bidderId: user.id } } }], status: { notIn: ["LIVE", "SCHEDULED"] } },
          orderBy: { closedAt: "desc" },
          take: 12,
          include,
        })
      : Promise.resolve([]),
  ]);
  const canCreate = user !== null && (hasRole(user, ["SELLER", "SUPER_ADMIN"]) || (user.role === "STORE_STAFF" && user.storeId !== null));

  return (
    <div>
      <AutoRefresh intervalMs={15_000} />
      <PageHeader
        eyebrow="Subastas en tiempo real"
        title="Subastas"
        description="Puja en vivo por cartas y lotes de vendedores verificados y tiendas oficiales de Monterrey. Si alguien puja en los últimos 2 minutos, la subasta se extiende +2 min."
        action={
          canCreate ? (
            <Link href="/subastas/nueva" className={btn.primary}>
              <PlusCircle className="size-4" /> Subastar
            </Link>
          ) : undefined
        }
      />
      {live.length === 0 ? (
        <EmptyState icon={<Gavel className="size-10" />} title="No hay subastas activas">
          Vuelve pronto o publica la tuya.
        </EmptyState>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4">
          {live.map((a) => (
            <AuctionCard key={a.id} auction={a} />
          ))}
        </div>
      )}

      {mine.length > 0 && (
        <>
          <h2 className="mt-10 mb-3 text-sm font-semibold tracking-wider text-white/45 uppercase">Tus subastas cerradas</h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4">
            {mine.map((a) => (
              <AuctionCard key={a.id} auction={a} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

type CardAuction = Prisma.AuctionGetPayload<{ include: typeof include }>;

function AuctionCard({ auction }: { auction: CardAuction }) {
  const first = auction.items[0]?.listing.catalog;
  const cards = auction.items.reduce((s, i) => s + i.quantity, 0);
  const open = auction.status === "LIVE" || auction.status === "SCHEDULED";
  return (
    <Link href={`/subastas/${auction.id}`} className="group">
      <Panel className="overflow-hidden transition group-hover:border-gold/40">
        <div className="relative p-3 pb-0">
          {first && <CardImage src={first.imageUrl} alt={first.name} />}
          {cards > 1 && <span className="absolute top-5 right-5 rounded-full bg-ink/85 px-2 py-0.5 text-[11px] font-bold">Lote ×{cards}</span>}
        </div>
        <div className="space-y-1.5 p-3">
          <div className="flex items-center justify-between gap-2">
            <StatusBadge status={auction.status} />
            {open && <Countdown to={(auction.status === "SCHEDULED" ? auction.startsAt : auction.endsAt).toISOString()} className="text-xs text-white/60" />}
          </div>
          <p className="line-clamp-2 text-sm font-semibold">{auction.title}</p>
          <p className="text-lg font-bold tabular-nums">{formatMXN(auction.currentBidCents ?? auction.startPriceCents)}</p>
          <p className="text-[11px] text-white/45">
            {auction.bidCount} pujas · {auction.store.name}
            {auction.buyoutPriceCents ? ` · Ya: ${formatMXN(auction.buyoutPriceCents)}` : ""}
          </p>
        </div>
      </Panel>
    </Link>
  );
}
