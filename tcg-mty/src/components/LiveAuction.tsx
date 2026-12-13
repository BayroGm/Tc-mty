"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Crown, Gavel, Loader2, Radio, Timer, TimerReset, Wallet, Zap } from "lucide-react";
import type { AuctionSnapshot } from "@/lib/auctions";
import { cancelAuctionAction, payPendingCheckout } from "@/lib/checkout-actions";
import { formatMXN } from "@/lib/config";
import { formatClock, useServerNow } from "@/components/ServerClock";
import { StatusBadge } from "@/components/CardBadges";
import { Panel, btn, input } from "@/components/ui";

type Snapshot = NonNullable<AuctionSnapshot>;
type Feedback = { ok: boolean; text: string } | null;

const SNIPE_WINDOW_MS = 120_000;

function useAuctionFeed(initial: Snapshot) {
  const [snap, setSnap] = useState(initial);
  const [mode, setMode] = useState<"sse" | "polling" | "connecting">("connecting");
  const failures = useRef(0);

  useEffect(() => {
    let source: EventSource | null = null;
    let poll: ReturnType<typeof setInterval> | null = null;
    let stopped = false;

    const accept = (data: Snapshot) => setSnap((prev) => (data.version >= prev.version || data.status !== prev.status ? data : prev));
    const startPolling = () => {
      if (poll) return;
      setMode("polling");
      poll = setInterval(async () => {
        if (document.visibilityState !== "visible") return;
        const res = await fetch(`/api/auctions/${initial.id}`, { cache: "no-store" }).catch(() => null);
        if (res?.ok) accept((await res.json()) as Snapshot);
      }, 3000);
    };
    const connect = () => {
      if (stopped || typeof EventSource === "undefined") return startPolling();
      source = new EventSource(`/api/auctions/${initial.id}/stream`);
      source.addEventListener("snapshot", (e) => {
        failures.current = 0;
        setMode("sse");
        accept(JSON.parse((e as MessageEvent).data) as Snapshot);
      });
      source.addEventListener("ping", (e) => {
        const { serverNow } = JSON.parse((e as MessageEvent).data) as { serverNow: string };
        setSnap((prev) => ({ ...prev, serverNow }));
      });
      source.onerror = () => {
        failures.current += 1;
        if (failures.current >= 3) {
          source?.close();
          startPolling();
        }
      };
    };
    connect();
    return () => {
      stopped = true;
      source?.close();
      if (poll) clearInterval(poll);
    };
  }, [initial.id]);

  return { snap, setSnap, mode };
}

export function LiveAuction({ initial, signedIn, walletBalanceCents }: { initial: Snapshot; signedIn: boolean; walletBalanceCents: number }) {
  const router = useRouter();
  const { snap, mode } = useAuctionFeed(initial);
  const now = useServerNow(snap.serverNow);
  const [amount, setAmount] = useState<string>(String(initial.minNextBidCents / 100));
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [busy, setBusy] = useState(false);
  const [pending, startTransition] = useTransition();
  const lastMin = useRef(initial.minNextBidCents);

  useEffect(() => {
    if (snap.minNextBidCents !== lastMin.current) {
      lastMin.current = snap.minNextBidCents;
      setAmount((prev) => (Math.round(Number(prev) * 100) < snap.minNextBidCents ? String(snap.minNextBidCents / 100) : prev));
    }
  }, [snap.minNextBidCents]);

  const open = snap.status === "LIVE" || snap.status === "SCHEDULED";
  const endsAt = new Date(snap.endsAt).getTime();
  const startsAt = new Date(snap.startsAt).getTime();
  const notStarted = now !== null && now < startsAt;
  const remaining = now === null ? null : endsAt - now;
  const timeUp = remaining !== null && remaining <= 0;
  const snipeZone = open && remaining !== null && remaining > 0 && remaining <= SNIPE_WINDOW_MS;
  const canAct = signedIn && open && !snap.isSeller && !notStarted && !timeUp;

  async function post(path: string, body: unknown) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        if (res.status === 401) router.push(`/login?callbackUrl=/subastas/${snap.id}`);
        throw new Error(data.error ?? "No se pudo completar.");
      }
      return data;
    } finally {
      setBusy(false);
    }
  }

  async function bid(cents: number) {
    try {
      const data = (await post(`/api/auctions/${snap.id}/bid`, { amountCents: cents })) as { bid: { extended: boolean } };
      setFeedback({ ok: true, text: data.bid.extended ? "¡Vas ganando! Tu puja extendió la subasta 2 minutos (anti-sniping)." : "¡Vas ganando!" });
    } catch (error) {
      setFeedback({ ok: false, text: error instanceof Error ? error.message : "Error" });
    }
  }

  async function buyout() {
    if (snap.buyoutPriceCents === null) return;
    const useWallet = walletBalanceCents >= snap.buyoutPriceCents;
    if (!window.confirm(`¿Comprar ya por ${formatMXN(snap.buyoutPriceCents)}? La subasta se cierra a tu favor${useWallet ? " y se cobra de tu saldo" : " y tendrás 24 h para pagar"}.`)) return;
    try {
      const data = (await post(`/api/auctions/${snap.id}/buyout`, { payWithWallet: useWallet })) as { paid: boolean };
      setFeedback({ ok: true, text: data.paid ? "¡Es tuya! Pagada con saldo y protegida en Escrow." : "¡Es tuya! Completa el pago para asegurarla." });
      router.refresh();
    } catch (error) {
      setFeedback({ ok: false, text: error instanceof Error ? error.message : "Error" });
    }
  }

  function pay(method: "WALLET" | "CARD") {
    if (!snap.winner?.checkoutId) return;
    const checkoutId = snap.winner.checkoutId;
    setFeedback(null);
    startTransition(async () => {
      const res = await payPendingCheckout(checkoutId, method);
      setFeedback({ ok: res.ok, text: res.message });
      if (res.redirectUrl) window.location.href = res.redirectUrl;
      else if (res.ok) router.refresh();
    });
  }

  function cancel() {
    if (!window.confirm("¿Cancelar la subasta? Las cartas regresan a tu inventario.")) return;
    startTransition(async () => {
      const res = await cancelAuctionAction(snap.id);
      setFeedback({ ok: res.ok, text: res.message });
      if (res.ok) router.refresh();
    });
  }

  const increments = [snap.minNextBidCents, snap.minNextBidCents + snap.minIncrementCents, snap.minNextBidCents + snap.minIncrementCents * 4].filter(
    (c) => snap.buyoutPriceCents === null || c < snap.buyoutPriceCents,
  );

  return (
    <div className="space-y-4">
      <Panel className={`p-5 ${snipeZone ? "border-rose-400/50 shadow-[0_0_0_1px_rgba(251,113,133,0.25)]" : ""}`}>
        <div className="flex items-center justify-between gap-2">
          <StatusBadge status={open && timeUp ? "ENDED" : snap.status} />
          <span className="flex items-center gap-1 text-[11px] text-white/40">
            <Radio className={`size-3 ${mode === "sse" ? "text-emerald-400" : "text-amber-300"}`} />
            {mode === "sse" ? "En vivo" : mode === "polling" ? "Actualizando" : "Conectando…"}
          </span>
        </div>

        <p className="mt-4 text-xs text-white/45">{snap.currentBidCents === null ? "Precio inicial" : `Puja actual · ${snap.bidCount} pujas`}</p>
        <p className="text-4xl font-bold tracking-tight tabular-nums">{formatMXN(snap.currentBidCents ?? snap.startPriceCents)}</p>
        {snap.leadingIsYou && open && (
          <p className="mt-1 flex items-center gap-1 text-sm font-semibold text-emerald-300">
            <Crown className="size-4" /> Vas ganando
          </p>
        )}

        <div className={`mt-4 rounded-xl p-3 ${snipeZone ? "bg-rose-500/15" : "bg-white/[0.04]"}`}>
          <p className="flex items-center gap-1.5 text-xs text-white/50">
            {snipeZone ? <TimerReset className="size-3.5 text-rose-300" /> : <Timer className="size-3.5" />}
            {!open ? "Cerró" : notStarted ? "Comienza en" : snipeZone ? "¡Últimos 2 minutos! Cada puja suma +2:00" : "Termina en"}
          </p>
          <p className={`font-mono text-3xl font-bold tabular-nums ${snipeZone ? "text-rose-200" : ""}`} suppressHydrationWarning>
            {!open || now === null ? "—" : formatClock(notStarted ? startsAt - now : endsAt - now)}
          </p>
          {snap.extensions > 0 && <p className="mt-1 text-[11px] text-white/40">Extendida {snap.extensions}× por anti-sniping (+{snap.extensions * 2} min)</p>}
        </div>

        {canAct && (
          <div className="mt-4 space-y-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void bid(Math.round(Number(amount) * 100));
              }}
              className="flex gap-2"
            >
              <div className="relative flex-1">
                <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-white/40">$</span>
                <input type="number" inputMode="decimal" step="1" min={snap.minNextBidCents / 100} value={amount} onChange={(e) => setAmount(e.target.value)} className={`${input} pl-7 tabular-nums`} />
              </div>
              <button type="submit" disabled={busy} className={btn.primary}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : <Gavel className="size-4" />} Pujar
              </button>
            </form>
            <div className="flex flex-wrap gap-2">
              {increments.map((c) => (
                <button key={c} type="button" disabled={busy} onClick={() => void bid(c)} className="rounded-full border border-line px-3 py-1 text-xs font-semibold tabular-nums hover:bg-white/[0.06]">
                  {formatMXN(c)}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-white/40">
              Mínimo {formatMXN(snap.minNextBidCents)} · incrementos de {formatMXN(snap.minIncrementCents)}. Al ganar tienes 24 h para pagar (Escrow).
            </p>
            {snap.buyoutAvailable && snap.buyoutPriceCents !== null && (
              <button type="button" onClick={() => void buyout()} disabled={busy} className={`${btn.secondary} w-full border-gold/40 text-gold`}>
                <Zap className="size-4" /> Compra Inmediata · {formatMXN(snap.buyoutPriceCents)}
              </button>
            )}
          </div>
        )}

        {!signedIn && open && (
          <Link href={`/login?callbackUrl=/subastas/${snap.id}`} className={`${btn.primary} mt-4 w-full`}>
            Inicia sesión para pujar
          </Link>
        )}

        {snap.isSeller && open && snap.bidCount === 0 && (
          <button type="button" onClick={cancel} disabled={pending} className={`${btn.ghost} mt-3 w-full text-rose-300`}>
            Cancelar subasta
          </button>
        )}

        {!open && (
          <p className="mt-4 text-sm text-white/60">
            {snap.status === "CANCELLED"
              ? (snap.closedReason ?? "Subasta cancelada.")
              : snap.hasWinner
                ? `${snap.wonByBuyout ? "Vendida por Compra Inmediata" : "Ganada"} en ${formatMXN(snap.currentBidCents ?? 0)}.`
                : "Terminó sin pujas."}
          </p>
        )}

        {snap.winner && (
          <div className="mt-4 rounded-xl border border-emerald-400/30 bg-emerald-400/10 p-3">
            <p className="flex items-center gap-1.5 text-sm font-semibold text-emerald-200">
              <Crown className="size-4" /> ¡Ganaste! {formatMXN(snap.winner.amountCents)}
            </p>
            {snap.winner.checkoutStatus === "PENDING_PAYMENT" ? (
              <>
                <p className="mt-1 text-xs text-white/60">
                  Pedido pendiente de pago. Liquida antes de{" "}
                  {snap.winner.payBy && new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Monterrey" }).format(new Date(snap.winner.payBy))} o se cancela.
                </p>
                <div className="mt-3 grid gap-2">
                  <button type="button" onClick={() => pay("WALLET")} disabled={pending || walletBalanceCents < snap.winner.amountCents} className={btn.primary}>
                    {pending ? <Loader2 className="size-4 animate-spin" /> : <Wallet className="size-4" />} Pagar con saldo ({formatMXN(walletBalanceCents)})
                  </button>
                  <button type="button" onClick={() => pay("CARD")} disabled={pending} className={btn.secondary}>
                    Pagar con Mercado Pago
                  </button>
                </div>
              </>
            ) : snap.winner.checkoutStatus === "PAID" ? (
              <Link href="/pedidos" className="mt-2 inline-block text-sm text-gold hover:underline">
                Pagado en Escrow · ver mis pedidos →
              </Link>
            ) : (
              <p className="mt-1 text-xs text-white/60">El plazo de pago venció.</p>
            )}
          </div>
        )}

        {feedback && <p className={`mt-3 text-sm ${feedback.ok ? "text-emerald-300" : "text-rose-300"}`}>{feedback.text}</p>}
      </Panel>

      <Panel className="p-4">
        <p className="mb-3 text-xs font-semibold tracking-wider text-white/40 uppercase">Historial de pujas</p>
        {snap.bids.length === 0 ? (
          <p className="text-sm text-white/45">Sé el primero en pujar.</p>
        ) : (
          <ul className="space-y-1.5">
            {snap.bids.map((b) => (
              <li key={b.id} className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-sm ${b.mine ? "bg-gold/10" : ""}`}>
                <span className="flex items-center gap-2">
                  <span className={b.status === "CANCELLED" ? "text-white/35 line-through" : ""}>{b.bidder}</span>
                  {b.extendedEnd && <span className="rounded bg-rose-400/15 px-1.5 text-[10px] text-rose-200">+2:00</span>}
                  {b.status === "WON" && <Crown className="size-3.5 text-emerald-300" />}
                </span>
                <span className="flex items-center gap-3">
                  <span className="text-[11px] text-white/35" suppressHydrationWarning>
                    {new Intl.DateTimeFormat("es-MX", { timeStyle: "medium", timeZone: "America/Monterrey" }).format(new Date(b.createdAt))}
                  </span>
                  <span className={`font-semibold tabular-nums ${b.status === "CANCELLED" ? "text-white/35 line-through" : ""}`}>{formatMXN(b.amountCents)}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
