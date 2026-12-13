import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { Crosshair, Filter, MapPin, Target } from "lucide-react";
import { db } from "@/lib/db";
import { getOptionalUser } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { BOUNTY_MIN_REWARD_CENTS, bountyBoard, bountyRequirement, myBounties } from "@/lib/bounties";
import { GAMES, GAME_LABEL, formatMXN, type GameId } from "@/lib/config";
import { CardImage } from "@/components/CardImage";
import { GameBadge, StatusBadge } from "@/components/CardBadges";
import { Countdown } from "@/components/Countdown";
import { BountyCreateModal } from "@/components/BountyCreateModal";
import { ClaimBountyButton } from "@/components/BountyActions";
import { EmptyState, PageHeader, PageSkeleton, Panel, btn, input } from "@/components/ui";

export const metadata: Metadata = {
  title: "Se Busca · Bounties | TCG MTY",
  description: "Recompensas por cartas que la comunidad de Monterrey está buscando. Reclama, deposita en tienda y cobra.",
};

export default function BountiesPage(props: PageProps<"/bounties">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Board {...props} />
    </Suspense>
  );
}

function param(v: string | string[] | undefined) {
  return typeof v === "string" ? v : "";
}

async function Board({ searchParams }: PageProps<"/bounties">) {
  const [sp, user, settings] = await Promise.all([searchParams, getOptionalUser(), getSettings()]);
  const game = GAMES.includes(param(sp.game) as GameId) ? param(sp.game) : "";
  const q = param(sp.q).trim().slice(0, 80);
  const min = Number(param(sp.min)) || 0;
  const max = Number(param(sp.max)) || 0;
  const sortRaw = param(sp.sort);
  const sort = sortRaw === "recent" || sortRaw === "ending" ? sortRaw : "reward";

  const [bounties, stores, storeAccount] = await Promise.all([
    bountyBoard({ game: game || undefined, q: q || undefined, minRewardCents: min ? min * 100 : undefined, maxRewardCents: max ? max * 100 : undefined, sort }),
    db.store.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, zone: true } }),
    user?.storeId ? db.store.findUnique({ where: { id: user.storeId }, select: { accountUserId: true } }) : null,
  ]);
  const mine = user ? await myBounties(user.id, storeAccount?.accountUserId ?? null) : null;
  const totalReward = bounties.reduce((s, b) => s + b.rewardCents, 0);

  const filterHref = (patch: Record<string, string>) => {
    const next = new URLSearchParams({ ...(game ? { game } : {}), ...(q ? { q } : {}), ...(min ? { min: String(min) } : {}), ...(max ? { max: String(max) } : {}), ...(sort !== "reward" ? { sort } : {}) });
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    const s = next.toString();
    return s ? `/bounties?${s}` : "/bounties";
  };

  return (
    <div>
      <PageHeader
        eyebrow="Se Busca"
        title="Bounties"
        description={
          <>
            {bounties.length} cartas buscadas · {formatMXN(totalReward)} en recompensas retenidas. Reclama una, deposítala en la tienda indicada en 48 h y cobra cuando el solicitante la recoja.
          </>
        }
        action={
          <BountyCreateModal
            stores={stores}
            balanceCents={user?.wallet?.balanceCents ?? 0}
            rate={settings.usdToMxnRate}
            feeBps={settings.escrowFeeBps}
            minRewardCents={BOUNTY_MIN_REWARD_CENTS}
            signedIn={Boolean(user)}
          />
        }
      />

      <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-4">
          <div className="scrollbar-none flex gap-1.5 overflow-x-auto">
            <Link href={filterHref({ game: "" })} className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold ${!game ? "border-gold/60 bg-gold/15 text-gold" : "border-line text-white/60 hover:text-white"}`}>
              Todos
            </Link>
            {GAMES.map((g) => (
              <Link key={g} href={filterHref({ game: g })} className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold ${game === g ? "border-gold/60 bg-gold/15 text-gold" : "border-line text-white/60 hover:text-white"}`}>
                {GAME_LABEL[g]}
              </Link>
            ))}
          </div>

          <form action="/bounties" className="grid gap-2 sm:grid-cols-[1fr_110px_110px_150px_auto]">
            {game && <input type="hidden" name="game" value={game} />}
            <input name="q" defaultValue={q} placeholder="Buscar carta…" className={input} />
            <input name="min" type="number" min={0} defaultValue={min || ""} placeholder="Mín $" className={input} />
            <input name="max" type="number" min={0} defaultValue={max || ""} placeholder="Máx $" className={input} />
            <select name="sort" defaultValue={sort} className={input}>
              <option value="reward">Mayor recompensa</option>
              <option value="recent">Más recientes</option>
              <option value="ending">Vencen pronto</option>
            </select>
            <button type="submit" className={btn.secondary}>
              <Filter className="size-4" /> Filtrar
            </button>
          </form>

          {bounties.length === 0 ? (
            <EmptyState icon={<Target className="size-10" />} title="No hay bounties con esos filtros">
              Publica lo que buscas y deja que la comunidad lo cace por ti.
            </EmptyState>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-3">
              {bounties.map((b) => {
                const own = user?.id === b.requesterId;
                return (
                  <Panel key={b.id} className="flex gap-3 p-3">
                    <Link href={`/bounties/${b.id}`} className="w-20 shrink-0">
                      <CardImage src={b.catalog.imageUrl} alt={b.catalog.name} foil={b.finish === "FOIL"} />
                    </Link>
                    <div className="flex min-w-0 flex-1 flex-col">
                      <div className="flex items-start justify-between gap-2">
                        <Link href={`/bounties/${b.id}`} className="min-w-0">
                          <p className="truncate font-semibold hover:underline">{b.catalog.name}</p>
                          <p className="truncate text-[11px] text-white/45">
                            {b.catalog.setCode} · {bountyRequirement(b)}
                          </p>
                        </Link>
                        <GameBadge game={b.catalog.game} />
                      </div>
                      <p className="mt-1.5 text-2xl font-bold tracking-tight text-gold tabular-nums">{formatMXN(b.rewardCents)}</p>
                      <p className="flex items-center gap-1 text-[11px] text-white/45">
                        <MapPin className="size-3" /> {b.store.name} · vence en <Countdown to={b.expiresAt.toISOString()} />
                      </p>
                      <div className="mt-auto pt-2">
                        {own ? (
                          <p className="text-[11px] text-white/40">Tu bounty</p>
                        ) : user ? (
                          <ClaimBountyButton bountyId={b.id} canClaimAsStore={user.role === "STORE_STAFF" && user.storeId === b.storeId} compact />
                        ) : (
                          <Link href={`/login?callbackUrl=/bounties/${b.id}`} className={`${btn.secondary} w-full py-2`}>
                            Inicia sesión para reclamar
                          </Link>
                        )}
                      </div>
                    </div>
                  </Panel>
                );
              })}
            </div>
          )}
        </div>

        <aside className="space-y-4">
          <Panel className="p-4">
            <p className="mb-3 flex items-center gap-1.5 text-xs font-semibold tracking-wider text-white/40 uppercase">
              <Crosshair className="size-3.5" /> Mis Bounties
            </p>
            {!mine ? (
              <p className="text-sm text-white/50">
                <Link href="/login?callbackUrl=/bounties" className="text-gold hover:underline">
                  Inicia sesión
                </Link>{" "}
                para publicar o cazar bounties.
              </p>
            ) : mine.requested.length === 0 && mine.hunting.length === 0 ? (
              <p className="text-sm text-white/50">Aún no publicas ni reclamas bounties.</p>
            ) : (
              <div className="space-y-4">
                {mine.hunting.filter((b) => b.status === "CLAIMED" || b.status === "READY_FOR_PICKUP").length > 0 && (
                  <div>
                    <p className="mb-1.5 text-[11px] font-semibold text-white/50">Cazando</p>
                    <ul className="space-y-1.5">
                      {mine.hunting
                        .filter((b) => b.status === "CLAIMED" || b.status === "READY_FOR_PICKUP")
                        .map((b) => (
                          <MineRow key={b.id} id={b.id} name={b.catalog.name} status={b.status} reward={b.rewardCents} hint={b.status === "CLAIMED" && b.depositDueAt ? `Deposita: ${b.depositCode}` : "Esperando al solicitante"} />
                        ))}
                    </ul>
                  </div>
                )}
                {mine.requested.length > 0 && (
                  <div>
                    <p className="mb-1.5 text-[11px] font-semibold text-white/50">Publicados por mí</p>
                    <ul className="space-y-1.5">
                      {mine.requested.slice(0, 12).map((b) => (
                        <MineRow
                          key={b.id}
                          id={b.id}
                          name={b.catalog.name}
                          status={b.status}
                          reward={b.rewardCents}
                          hint={b.status === "READY_FOR_PICKUP" ? `Recoge en ${b.store.name}` : b.status === "CLAIMED" ? "Un cazador la trae" : b.status === "OPEN" ? "Buscando cazador" : ""}
                        />
                      ))}
                    </ul>
                  </div>
                )}
                {mine.hunting.some((b) => b.status === "COMPLETED") && (
                  <p className="text-[11px] text-white/40">
                    Cobrado como cazador: {formatMXN(mine.hunting.filter((b) => b.status === "COMPLETED").reduce((s, b) => s + b.rewardCents - b.feeCents - b.taxWithheldCents, 0))}
                  </p>
                )}
              </div>
            )}
            {user && (
              <p className="mt-4 border-t border-line pt-3 text-[11px] text-white/45">
                Tu reputación: <b className="text-white">{user.reputation}</b>/100 · Se requieren 40 para cazar.
              </p>
            )}
          </Panel>
          <Panel className="p-4 text-xs text-white/55">
            <p className="mb-2 font-semibold text-white/75">¿Cómo funciona?</p>
            <ol className="list-decimal space-y-1 pl-4">
              <li>El solicitante retiene la recompensa en Escrow.</li>
              <li>Un cazador reclama y tiene 48 h para depositar en la tienda.</li>
              <li>La tienda valida condición e idioma y genera el QR de retiro.</li>
              <li>Al recoger con PIN, el cazador cobra la recompensa menos {settings.escrowFeeBps / 100}% de comisión.</li>
            </ol>
          </Panel>
        </aside>
      </div>
    </div>
  );
}

function MineRow({ id, name, status, reward, hint }: { id: string; name: string; status: string; reward: number; hint: string }) {
  return (
    <li>
      <Link href={`/bounties/${id}`} className="block rounded-lg border border-line bg-white/[0.02] px-3 py-2 hover:bg-white/[0.05]">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-sm font-medium">{name}</span>
          <span className="text-xs tabular-nums text-gold">{formatMXN(reward)}</span>
        </div>
        <div className="mt-1 flex items-center justify-between gap-2">
          <StatusBadge status={status} />
          {hint && <span className="truncate font-mono text-[10px] text-white/45">{hint}</span>}
        </div>
      </Link>
    </li>
  );
}
