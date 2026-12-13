import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarDays, Clock3, Handshake, MapPin, ShieldCheck, Store } from "lucide-react";
import { getOptionalUser } from "@/lib/session";
import { publicBinder, publicProfileHeader, publicProfileUrl, trustMetrics } from "@/lib/public-profile";
import { reputationTier, MIN_REPUTATION_TO_TRADE } from "@/lib/reputation";
import { levelTitle } from "@/lib/xp-rules";
import { PublicBinder } from "@/components/PublicBinder";
import { ShareProfile } from "@/components/ShareProfile";
import { BadgeRow, LevelPill, XpBar } from "@/components/xp/LevelBadges";
import { PageSkeleton, Panel } from "@/components/ui";

/** Dynamic preview for WhatsApp / social shares of /@handle. */
export async function generateMetadata({ params }: PageProps<"/u/[handle]">): Promise<Metadata> {
  const { handle } = await params;
  const profile = await publicProfileHeader(handle);
  if (!profile) return { title: "Carpeta no encontrada · TCG MTY", robots: { index: false } };
  const url = publicProfileUrl(profile.handle);
  const title = `Carpeta de @${profile.handle} · TCG MTY`;
  const description = `${profile.cardsAvailable} carta${profile.cardsAvailable === 1 ? "" : "s"} disponible${profile.cardsAvailable === 1 ? "" : "s"} en Monterrey · Nivel ${profile.level} ${levelTitle(profile.level)} · ${profile.completedDeals} tratos completados. Compra con Escrow o propón un Trade + Cash con entrega en tienda.`;
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, siteName: "TCG MTY", locale: "es_MX", type: "profile", username: profile.handle },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default function PublicProfilePage(props: PageProps<"/u/[handle]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PublicProfile {...props} />
    </Suspense>
  );
}

const monthYear = new Intl.DateTimeFormat("es-MX", { month: "long", year: "numeric", timeZone: "America/Monterrey" });

function formatHours(hours: number) {
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} min`;
  if (hours < 48) return `${hours.toFixed(hours < 10 ? 1 : 0)} h`;
  return `${(hours / 24).toFixed(1)} días`;
}

async function PublicProfile({ params }: PageProps<"/u/[handle]">) {
  const [{ handle }, viewer] = await Promise.all([params, getOptionalUser()]);
  const profile = await publicProfileHeader(handle);
  if (!profile) notFound();
  const [metrics, cards] = await Promise.all([trustMetrics(profile.id), publicBinder(profile.id)]);
  const tier = reputationTier(profile.reputation);
  const isOwner = viewer?.id === profile.id;
  const url = publicProfileUrl(profile.handle);
  const legend = profile.badges.includes("MTY_LEGEND");

  return (
    <div className="mx-auto max-w-6xl">
      <Panel className={`mb-5 overflow-hidden ${legend ? "border-amber-300/50" : ""}`}>
        <div className="bg-gradient-to-br from-gold/15 via-transparent to-mana/15 p-5 sm:p-6">
          <div className="flex flex-wrap items-start gap-4">
            {profile.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={profile.image} alt="" referrerPolicy="no-referrer" className={`size-20 rounded-2xl object-cover ${legend ? "ring-2 ring-amber-300" : ""}`} />
            ) : (
              <span className={`grid size-20 place-items-center rounded-2xl text-3xl font-black text-ink ${legend ? "ring-2 ring-amber-300" : ""}`} style={{ background: profile.avatarColor }}>
                {profile.name[0]?.toUpperCase()}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2">
                <span className="text-2xl font-bold tracking-tight">{profile.name}</span>
                <LevelPill level={profile.level} />
              </p>
              <p className="text-sm text-white/55">
                @{profile.handle}
                {profile.storeAccount ? ` · Cuenta oficial de ${profile.storeAccount.name}` : ""}
              </p>
              {profile.tagline && <p className="mt-1.5 max-w-xl text-sm text-white/70">{profile.tagline}</p>}
              <div className="mt-3 max-w-sm">
                <XpBar xp={profile.xp} compact />
                <p className="mt-1 text-[11px] text-white/45">
                  Nivel {profile.level} · {levelTitle(profile.level)} · {profile.xp.toLocaleString("es-MX")} XP
                </p>
              </div>
            </div>
            <ShareProfile url={url} title={`Carpeta de @${profile.handle}`} text={`Mira la carpeta de @${profile.handle} en TCG MTY (${profile.cardsAvailable} cartas):`} />
          </div>
          <div className="mt-4">
            <BadgeRow badges={profile.badges} showPerk={false} empty="Aún sin insignias." />
          </div>
        </div>

        <dl className="grid grid-cols-2 divide-line border-t border-line sm:grid-cols-4 sm:divide-x">
          <Metric icon={<ShieldCheck className="size-4" />} label="Reputación">
            <span className={tier.className}>
              {profile.reputation}/100 · {tier.label}
            </span>
          </Metric>
          <Metric icon={<Handshake className="size-4" />} label="Tratos completados">
            {profile.completedDeals}
          </Metric>
          <Metric icon={<Clock3 className="size-4" />} label="Depósito promedio">
            {metrics.avgDepositHours === null ? "Sin ventas aún" : `${formatHours(metrics.avgDepositHours)}${metrics.onTimePct !== null ? ` · ${metrics.onTimePct}% a tiempo` : ""}`}
          </Metric>
          <Metric icon={<Store className="size-4" />} label="Tienda frecuente">
            {metrics.frequentStore ? (
              <span>
                {metrics.frequentStore.name}
                <span className="block text-[10px] font-normal text-white/45">
                  <MapPin className="inline size-3" /> {metrics.frequentStore.zone}
                </span>
              </span>
            ) : (
              "—"
            )}
          </Metric>
        </dl>
        <p className="flex items-center gap-1.5 border-t border-line px-5 py-2 text-[11px] text-white/40">
          <CalendarDays className="size-3.5" /> Miembro desde {monthYear.format(profile.memberSince)}
        </p>
      </Panel>

      {isOwner && (
        <p className="mb-4 rounded-xl border border-line bg-white/[0.03] px-4 py-3 text-xs text-white/60">
          Así ven tu carpeta los demás. Comparte el enlace por WhatsApp o muestra el QR en la mesa. Cambia tu usuario en{" "}
          <Link href="/perfil/ajustes" className="text-gold underline">
            Ajustes
          </Link>
          .
        </p>
      )}

      <PublicBinder
        handle={profile.handle}
        cards={cards}
        viewer={{
          signedIn: viewer !== null,
          isOwner,
          canTrade: !profile.storeAccount && (viewer === null || viewer.reputation >= MIN_REPUTATION_TO_TRADE),
        }}
      />
    </div>
  );
}

function Metric({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="px-5 py-3">
      <dt className="flex items-center gap-1.5 text-[11px] text-white/45">
        {icon} {label}
      </dt>
      <dd className="mt-0.5 text-sm font-semibold">{children}</dd>
    </div>
  );
}
