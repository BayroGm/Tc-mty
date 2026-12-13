import { Suspense } from "react";
import Link from "next/link";
import { ArrowLeft, UserX } from "lucide-react";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { TRADE_MAX_CASH_CENTS, tradeableListings } from "@/lib/trades";
import { MIN_REPUTATION_TO_TRADE } from "@/lib/reputation";
import { TradeBuilder } from "@/components/TradeBuilder";
import { Avatar, EmptyState, PageHeader, PageSkeleton } from "@/components/ui";

export default function NewTradePage(props: PageProps<"/intercambios/nuevo">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewTrade {...props} />
    </Suspense>
  );
}

async function NewTrade({ searchParams }: PageProps<"/intercambios/nuevo">) {
  const [sp, user, settings] = await Promise.all([searchParams, getCurrentUser(), getSettings()]);
  const listingId = typeof sp.listing === "string" ? sp.listing : null;
  const handle = typeof sp.con === "string" ? sp.con.replace(/^@/, "").toLowerCase() : null;
  const preselected = typeof sp.listings === "string" ? sp.listings.split(",").filter(Boolean).slice(0, 12) : [];

  const seed = listingId ? await db.listing.findUnique({ where: { id: listingId }, include: { seller: true } }) : null;
  const counterparty = seed?.seller ?? (handle ? await db.user.findUnique({ where: { handle } }) : null);
  const isStoreAccount = counterparty ? Boolean(await db.store.findFirst({ where: { accountUserId: counterparty.id }, select: { id: true } })) : false;

  const back = (
    <Link href={listingId ? `/carta/${listingId}` : handle ? `/@${handle}` : "/intercambios"} className="mb-4 inline-flex items-center gap-1.5 text-sm text-white/55 hover:text-white">
      <ArrowLeft className="size-4" /> Volver
    </Link>
  );

  if (!counterparty || counterparty.suspendedAt || isStoreAccount || counterparty.id === user.id) {
    return (
      <div>
        {back}
        <EmptyState icon={<UserX className="size-10" />} title="No puedes iniciar este intercambio">
          {counterparty?.id === user.id
            ? "Esa publicación es tuya."
            : isStoreAccount
              ? "Las tiendas oficiales venden su inventario; no participan en intercambios P2P."
              : "Abre la carta de otro usuario y elige “Proponer intercambio”."}
        </EmptyState>
      </div>
    );
  }
  if (user.reputation < MIN_REPUTATION_TO_TRADE) {
    return (
      <div>
        {back}
        <EmptyState icon={<UserX className="size-10" />} title="Tu reputación es muy baja para intercambiar">
          Necesitas al menos {MIN_REPUTATION_TO_TRADE} puntos (tienes {user.reputation}). Completa tus entregas pendientes.
        </EmptyState>
      </div>
    );
  }

  const [mine, theirs, stores] = await Promise.all([
    tradeableListings(user.id),
    tradeableListings(counterparty.id),
    db.store.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, zone: true } }),
  ]);
  const name = counterparty.handle ? `@${counterparty.handle}` : (counterparty.name ?? "Usuario");
  const wanted = new Set([...(seed ? [seed.id] : []), ...preselected]);
  const initialTheirs = Object.fromEntries(theirs.filter((l) => wanted.has(l.id)).map((l) => [l.id, 1]));
  const firstPick = theirs.find((l) => wanted.has(l.id));

  return (
    <div>
      {back}
      <PageHeader
        eyebrow="Intercambio con efectivo custodiado"
        title="Proponer intercambio"
        description={
          <span className="inline-flex items-center gap-2">
            <Avatar name={name.replace("@", "")} color={counterparty.avatarColor} size={22} /> {name} · reputación {counterparty.reputation}/100. Tendrá 24 h para aceptar, rechazar o contraofertar.
          </span>
        }
      />
      <TradeBuilder
        mode="propose"
        counterparty={{ id: counterparty.id, name }}
        myListings={mine}
        theirListings={theirs}
        initialTheirs={initialTheirs}
        stores={stores}
        initialStoreId={seed?.preferredStoreId ?? firstPick?.preferredStoreId ?? stores[0]?.id ?? ""}
        feeCents={settings.tradeFeeCents}
        balanceCents={user.wallet?.balanceCents ?? 0}
        maxCashCents={TRADE_MAX_CASH_CENTS}
      />
    </div>
  );
}
