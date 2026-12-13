import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Clock, MapPin } from "lucide-react";
import { db } from "@/lib/db";
import { getOptionalUser } from "@/lib/session";
import { lootRoom } from "@/lib/loot";
import { formatMXN } from "@/lib/config";
import { LootRoom } from "@/components/LootRoom";
import { PageSkeleton } from "@/components/ui";

const appUrl = () => (process.env.APP_URL ?? process.env.AUTH_URL ?? "https://tcgmty.mx").replace(/\/$/, "");

/** Rich preview for WhatsApp / social shares: drop art, store and opening time. */
export async function generateMetadata({ params }: PageProps<"/loot/[storeSlug]">): Promise<Metadata> {
  const { storeSlug } = await params;
  const store = await db.store.findUnique({ where: { slug: storeSlug } });
  if (!store) return { title: "Hora de Loot · TCG MTY" };
  const event = await db.lootEvent.findFirst({
    where: { storeId: store.id, status: "ACTIVE", endsAt: { gt: new Date() } },
    orderBy: { startsAt: "asc" },
    include: { items: { include: { catalog: true }, orderBy: { sortOrder: "asc" } } },
  });
  const url = `${appUrl()}/loot/${store.slug}`;
  if (!event) {
    const description = `Drops relámpago de ${store.name} (${store.zone}, Monterrey) en TCG MTY. Activa tus notificaciones para el próximo.`;
    return { title: `Hora de Loot · ${store.name}`, description, openGraph: { title: `Hora de Loot · ${store.name}`, description, url, siteName: "TCG MTY", locale: "es_MX", type: "website" } };
  }
  const when = new Intl.DateTimeFormat("es-MX", { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit", timeZone: "America/Monterrey" }).format(event.startsAt);
  const pieces = event.items.reduce((s, i) => s + i.totalQuantity, 0);
  const cheapest = event.items.length ? Math.min(...event.items.map((i) => i.dropPriceCents)) : 0;
  const image = event.imageUrl ?? event.items[0]?.catalog.imageUrl;
  const title = `⚡ ${event.title} · ${store.name}`;
  const description = `Abre el ${when} (hora MTY). ${pieces} piezas con precio de drop${cheapest ? ` desde ${formatMXN(cheapest)}` : ""}. Máx. ${event.maxItemsPerUser} por persona; recoges hoy mismo en ${store.name}.`;
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, siteName: "TCG MTY", locale: "es_MX", type: "website", images: image ? [{ url: image, alt: event.title }] : undefined },
    twitter: { card: image ? "summary_large_image" : "summary", title, description, images: image ? [image] : undefined },
  };
}

export default function LootStorePage(props: PageProps<"/loot/[storeSlug]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <LootStore {...props} />
    </Suspense>
  );
}

async function LootStore({ params }: PageProps<"/loot/[storeSlug]">) {
  const [{ storeSlug }, user] = await Promise.all([params, getOptionalUser()]);
  const room = await lootRoom(storeSlug, user?.id ?? null);
  if (!room) notFound();

  return (
    <div className="mx-auto max-w-5xl">
      <Link href="/loot" className="mb-4 inline-flex items-center gap-1.5 text-sm text-white/55 hover:text-white">
        <ArrowLeft className="size-4" /> Hora de Loot
      </Link>
      <div className="mb-5 overflow-hidden rounded-2xl border border-line" style={{ background: `linear-gradient(135deg, ${room.store.accent}33, transparent 70%)` }}>
        <div className="p-5">
          <p className="text-xs font-semibold tracking-wider text-gold uppercase">Hora de Loot · {room.store.name}</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">{room.event?.title ?? "Próximo drop"}</h1>
          {room.event?.description && <p className="mt-2 max-w-2xl text-sm text-white/65">{room.event.description}</p>}
          <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-white/55">
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3.5" /> {room.store.address}
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="size-3.5" /> {room.store.hours}
            </span>
          </p>
        </div>
      </div>
      <LootRoom room={room} signedIn={user !== null} walletBalanceCents={user?.wallet?.balanceCents ?? 0} />
    </div>
  );
}
