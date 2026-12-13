"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Clock, Crown, Loader2, Lock, QrCode, Sparkles, Wallet, Zap } from "lucide-react";
import type { LootRoom as LootRoomData } from "@/lib/loot";
import { payPendingCheckout } from "@/lib/checkout-actions";
import { formatMXN } from "@/lib/config";
import { formatClock, useServerNow } from "@/components/ServerClock";
import { CardImage } from "@/components/CardImage";
import { ConditionBadge, FinishBadge, LanguageBadge } from "@/components/CardBadges";
import { Panel, btn } from "@/components/ui";

type Feedback = { ok: boolean; text: string } | null;

export function LootRoom({ room, signedIn, walletBalanceCents }: { room: LootRoomData; signedIn: boolean; walletBalanceCents: number }) {
  const router = useRouter();
  const now = useServerNow(room.serverNow);
  const [claiming, setClaiming] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [pending, startTransition] = useTransition();
  const event = room.event;
  const opensAt = event ? new Date(event.opensAt).getTime() : 0;
  const endsAt = event ? new Date(event.endsAt).getTime() : 0;
  const isOpen = Boolean(event && now !== null && now >= opensAt && now < endsAt);
  const beforeOpen = Boolean(event && now !== null && now < opensAt);
  const reachedLimit = event ? room.myClaims.length >= event.maxItemsPerUser : false;
  const publicOpensAt = event ? new Date(event.publicOpensAt).getTime() : 0;
  const inVipWindow = Boolean(event && room.earlyAccess && now !== null && now >= opensAt && now < publicOpensAt);

  const phase = !event || now === null ? "idle" : now >= endsAt ? "closed" : now >= opensAt ? "open" : opensAt - now < 90_000 ? "soon" : "far";

  useEffect(() => {
    if (phase !== "open" && phase !== "soon") return;
    const id = setInterval(
      () => {
        if (document.visibilityState === "visible") router.refresh();
      },
      phase === "open" ? 4000 : 15_000,
    );
    return () => clearInterval(id);
  }, [phase, router]);

  async function claim(itemId: string) {
    if (!signedIn) {
      router.push(`/login?callbackUrl=/loot/${room.store.slug}`);
      return;
    }
    setClaiming(itemId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/loot/${itemId}/claim`, { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { error?: string; claim?: { cardName: string } };
      if (!res.ok || !data.claim) throw new Error(data.error ?? "No se pudo reclamar.");
      setFeedback({ ok: true, text: `¡${data.claim.cardName} es tuya por 10 minutos! Paga para asegurarla.` });
      router.refresh();
    } catch (error) {
      setFeedback({ ok: false, text: error instanceof Error ? error.message : "Error" });
      router.refresh();
    } finally {
      setClaiming(null);
    }
  }

  function pay(checkoutId: string, method: "WALLET" | "CARD") {
    setFeedback(null);
    startTransition(async () => {
      const res = await payPendingCheckout(checkoutId, method);
      setFeedback({ ok: res.ok, text: res.message });
      if (res.redirectUrl) window.location.href = res.redirectUrl;
      else router.refresh();
    });
  }

  if (!event) {
    return (
      <Panel className="p-8 text-center">
        <Sparkles className="mx-auto mb-3 size-10 text-white/30" />
        <p className="font-semibold">{room.store.name} no tiene un drop programado</p>
        <p className="mt-1 text-sm text-white/50">
          {room.lastEvent ? `El último drop ("${room.lastEvent.title}") ya terminó.` : "Sigue a la tienda para enterarte del próximo."} Mientras tanto, explora el marketplace.
        </p>
        <Link href="/loot" className={`${btn.secondary} mt-4`}>
          Ver otros drops
        </Link>
      </Panel>
    );
  }

  return (
    <div className="space-y-5">
      <Panel className={`p-5 text-center ${isOpen ? "border-gold/50" : ""}`}>
        <p className="text-xs font-semibold tracking-wider text-white/45 uppercase">{beforeOpen ? "Abre en" : isOpen ? "¡El drop está abierto! Cierra en" : "Drop cerrado"}</p>
        <p className={`mt-1 font-mono text-5xl font-black tracking-tight tabular-nums sm:text-6xl ${isOpen ? "text-gold" : ""}`} suppressHydrationWarning>
          {now === null ? "--:--:--" : beforeOpen ? formatClock(opensAt - now) : isOpen ? formatClock(endsAt - now) : "00:00:00"}
        </p>
        <p className="mt-2 text-xs text-white/50">
          {new Intl.DateTimeFormat("es-MX", { dateStyle: "full", timeStyle: "short", timeZone: "America/Monterrey" }).format(new Date(event.startsAt))} · máximo {event.maxItemsPerUser}{" "}
          {event.maxItemsPerUser === 1 ? "pieza" : "piezas"} por persona · 10 min para pagar
        </p>
        {event.earlyAccessSeconds > 0 &&
          (room.earlyAccess ? (
            <p className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-violet-400/40 bg-violet-400/10 px-3 py-1 text-xs font-semibold text-violet-200">
              <Crown className="size-3.5" />
              {inVipWindow ? "Acceso anticipado VIP activo: ¡reclama antes que nadie!" : `Eres VIP: reclamas ${event.earlyAccessSeconds} s antes de la apertura pública.`}
            </p>
          ) : (
            <p className="mt-3 text-[11px] text-white/45">
              <Crown className="inline size-3 text-violet-300" /> {room.earlyAccessRule}: reclaman {event.earlyAccessSeconds} s antes.
            </p>
          ))}
        {feedback && <p className={`mt-3 text-sm font-medium ${feedback.ok ? "text-emerald-300" : "text-rose-300"}`}>{feedback.text}</p>}
      </Panel>

      {room.myClaims.length > 0 && (
        <Panel className="p-4">
          <p className="mb-3 text-xs font-semibold tracking-wider text-white/40 uppercase">Tus piezas</p>
          <ul className="space-y-3">
            {room.myClaims.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={c.imageUrl} alt="" className="h-14 w-10 rounded object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{c.cardName}</p>
                  <p className="text-xs text-white/55">
                    {formatMXN(c.priceCents)} ·{" "}
                    {c.status === "RESERVED" ? (
                      <span className="text-amber-200" suppressHydrationWarning>
                        <Clock className="inline size-3" /> Reservado · paga en {now === null ? "—" : formatClock(new Date(c.expiresAt).getTime() - now)}
                      </span>
                    ) : (
                      <span className="text-emerald-300">Pagado · recoge hoy en {room.store.name}</span>
                    )}
                  </p>
                </div>
                {c.status === "RESERVED" && c.checkoutId ? (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={pending || walletBalanceCents < c.priceCents} onClick={() => pay(c.checkoutId!, "WALLET")} className={btn.primary}>
                      {pending ? <Loader2 className="size-4 animate-spin" /> : <Wallet className="size-4" />} Saldo ({formatMXN(walletBalanceCents)})
                    </button>
                    <button type="button" disabled={pending} onClick={() => pay(c.checkoutId!, "CARD")} className={btn.secondary}>
                      Mercado Pago
                    </button>
                  </div>
                ) : c.orderId ? (
                  <Link href={`/pedidos/${c.orderId}`} className={btn.secondary}>
                    <QrCode className="size-4" /> Pase QR
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {event.items.map((item) => {
          const soldOut = item.remaining === 0;
          const disabled = !isOpen || soldOut || reachedLimit || claiming !== null;
          return (
            <Panel key={item.id} className="flex flex-col p-3">
              <div className="relative">
                <CardImage src={item.imageUrl} alt={item.name} foil={item.finish === "FOIL"} />
                {soldOut && <span className="absolute inset-0 grid place-items-center rounded-xl bg-ink/70 text-lg font-black tracking-wider text-rose-200">AGOTADO</span>}
              </div>
              <p className="mt-2 text-sm font-semibold">{item.name}</p>
              <p className="text-[11px] text-white/45">
                {item.setName} ({item.setCode.toUpperCase()})
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1">
                <ConditionBadge condition={item.condition} />
                <LanguageBadge language={item.language} />
                <FinishBadge finish={item.finish} game={item.game} />
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-lg font-bold text-gold tabular-nums">{formatMXN(item.dropPriceCents)}</span>
                {item.regularPriceCents > item.dropPriceCents && <span className="text-xs text-white/35 line-through">{formatMXN(item.regularPriceCents)}</span>}
              </div>
              <p className="text-[11px] text-white/45">
                {item.remaining} de {item.total} disponibles
              </p>
              <button type="button" disabled={disabled} onClick={() => void claim(item.id)} className={`${btn.primary} mt-3 w-full`}>
                {claiming === item.id ? <Loader2 className="size-4 animate-spin" /> : isOpen ? <Zap className="size-4" /> : <Lock className="size-4" />}
                {soldOut ? "Agotado" : beforeOpen ? "Bloqueado" : !isOpen ? "Cerrado" : reachedLimit ? "Límite alcanzado" : "Reclamar"}
              </button>
            </Panel>
          );
        })}
      </div>
    </div>
  );
}
