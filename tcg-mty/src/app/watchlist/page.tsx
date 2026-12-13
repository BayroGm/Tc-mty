import { Suspense } from "react";
import type { Metadata } from "next";
import { getCurrentUser } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { PRICE_WATCH_MAX_PER_USER, watchesForUser } from "@/lib/price-watch";
import { WatchlistManager, type WatchRow } from "@/components/WatchlistManager";
import { PageHeader, PageSkeleton } from "@/components/ui";

export const metadata: Metadata = { title: "Watchlist · Alertas de precio | TCG MTY" };

export default function WatchlistPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Watchlist />
    </Suspense>
  );
}

async function Watchlist() {
  const [user, settings] = await Promise.all([getCurrentUser(), getSettings()]);
  const watches = await watchesForUser(user.id);
  const rows: WatchRow[] = watches.map((w) => ({
    id: w.id,
    active: w.active,
    card: { name: w.catalog.name, setCode: w.catalog.setCode, game: w.catalog.game, imageUrl: w.catalog.imageUrl },
    anyPrinting: w.anyPrinting,
    minCondition: w.minCondition,
    language: w.language,
    finish: w.finish,
    targetPriceCents: w.targetPriceCents,
    maxRefPct: w.maxRefPct,
    thresholdCents: w.threshold,
    triggerCount: w.triggerCount,
    lastTriggeredAt: w.lastTriggeredAt?.toISOString() ?? null,
    cheapest: w.cheapest ? { listingId: w.cheapest.id, priceCents: w.cheapest.priceCents, condition: w.cheapest.condition, matches: w.cheapestMatches } : null,
    hits: w.hits.map((h) => ({ listingId: h.listingId, priceCents: h.priceCents, at: h.updatedAt.toISOString(), available: h.listing.status === "ACTIVE" && h.listing.quantity > 0 })),
  }));
  const active = rows.filter((r) => r.active).length;
  return (
    <div>
      <PageHeader
        eyebrow="Alertas de precio"
        title="Watchlist"
        description={`${active} alerta(s) activa(s) de ${PRICE_WATCH_MAX_PER_USER}. Te avisamos en la app (y WhatsApp si lo activaste) en cuanto alguien publique o baje una carta al precio que buscas.`}
      />
      <WatchlistManager watches={rows} rate={settings.usdToMxnRate} />
    </div>
  );
}
