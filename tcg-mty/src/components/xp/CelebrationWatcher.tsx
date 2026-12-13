"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createPortal } from "react-dom";
import { PartyPopper, X } from "lucide-react";
import { BADGES, LOOT_EARLY_ACCESS_LEVEL, type BadgeName } from "@/lib/xp-rules";

type LevelCelebration = { kind: "level"; id: string; level: number; xp: number; title: string };
type BadgeCelebration = { kind: "badge"; id: string; badge: BadgeName };
type Celebration = LevelCelebration | BadgeCelebration;

type Pending = { levels: { id: string; level: number; xp: number; title: string }[]; badges: { id: string; badge: BadgeName }[] };

const CONFETTI = ["#f5c451", "#8b7cf6", "#34d399", "#f472b6", "#60a5fa"];

/**
 * Polls /api/me/celebrations on navigation and when the tab regains focus, then plays the queue:
 * a modal for level-ups and a toast for badges. Each item is acknowledged once dismissed.
 */
export function CelebrationWatcher() {
  const pathname = usePathname();
  const [queue, setQueue] = useState<Celebration[]>([]);
  const seen = useRef(new Set<string>());

  const load = useCallback(async () => {
    const res = await fetch("/api/me/celebrations", { cache: "no-store" }).catch(() => null);
    if (!res?.ok) return;
    const data = (await res.json()) as Pending;
    const fresh: Celebration[] = [
      // Only the highest pending level gets a modal; older ones are acknowledged with it.
      ...data.levels.slice(-1).map((l) => ({ kind: "level" as const, ...l })),
      ...data.badges.map((b) => ({ kind: "badge" as const, ...b })),
    ].filter((c) => !seen.current.has(c.id));
    const skipped = data.levels.slice(0, -1).map((l) => l.id);
    if (skipped.length) void ack({ levels: skipped, badges: [] });
    fresh.forEach((c) => seen.current.add(c.id));
    if (fresh.length) setQueue((q) => [...q, ...fresh]);
  }, []);

  useEffect(() => {
    const id = setTimeout(load, 600);
    return () => clearTimeout(id);
  }, [pathname, load]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load]);

  const current = queue[0];

  const dismiss = useCallback(() => {
    if (!current) return;
    void ack(current.kind === "level" ? { levels: [current.id], badges: [] } : { levels: [], badges: [current.id] });
    setQueue((q) => q.slice(1));
  }, [current]);

  useEffect(() => {
    if (current?.kind !== "badge") return;
    const id = setTimeout(dismiss, 7000);
    return () => clearTimeout(id);
  }, [current, dismiss]);

  useEffect(() => {
    if (current?.kind !== "level") return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && dismiss();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current, dismiss]);

  if (!current) return null;

  if (current.kind === "badge") {
    const meta = BADGES[current.badge];
    return createPortal(
      <div role="status" aria-live="polite" className="fixed inset-x-3 bottom-24 z-[70] mx-auto max-w-sm animate-[celebrate-in_.35s_ease-out] lg:bottom-6">
        <div className={`flex items-start gap-3 rounded-2xl border p-4 shadow-2xl shadow-black/60 backdrop-blur-xl ${meta.tone} bg-panel-2/95`}>
          <span className="text-3xl leading-none">{meta.emoji}</span>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-bold tracking-wider uppercase opacity-80">Insignia desbloqueada</p>
            <p className="font-bold">{meta.label}</p>
            <p className="mt-0.5 text-xs opacity-85">{meta.perk}</p>
            <Link href="/perfil#insignias" onClick={dismiss} className="mt-2 inline-block text-xs font-semibold underline underline-offset-2">
              Ver mis insignias
            </Link>
          </div>
          <button type="button" onClick={dismiss} aria-label="Cerrar" className="rounded-full p-1 opacity-70 hover:opacity-100">
            <X className="size-4" />
          </button>
        </div>
      </div>,
      document.body,
    );
  }

  // Portal: the watcher lives inside the sticky header, whose backdrop-filter would otherwise
  // become the containing block of these fixed overlays.
  return createPortal(
    <div role="dialog" aria-modal="true" aria-labelledby="level-up-title" className="fixed inset-0 z-[80] grid place-items-center bg-black/70 p-4 backdrop-blur-sm" onClick={dismiss}>
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
        {Array.from({ length: 36 }).map((_, i) => (
          <span
            key={i}
            className="absolute top-[-5%] block h-3 w-1.5 animate-[confetti-fall_2.8s_linear_infinite] rounded-sm"
            style={{ left: `${(i * 37) % 100}%`, background: CONFETTI[i % CONFETTI.length], animationDelay: `${(i % 12) * 0.18}s`, transform: `rotate(${i * 29}deg)` }}
          />
        ))}
      </div>
      <div className="relative w-full max-w-sm animate-[celebrate-in_.4s_ease-out] rounded-3xl border border-gold/50 bg-panel-2 p-6 text-center shadow-2xl shadow-gold/10" onClick={(e) => e.stopPropagation()}>
        <PartyPopper className="mx-auto size-10 text-gold" />
        <p className="mt-3 text-xs font-bold tracking-[0.2em] text-gold uppercase">¡Subiste de nivel!</p>
        <p id="level-up-title" className="mt-1 bg-gradient-to-br from-gold via-amber-200 to-mana bg-clip-text text-7xl font-black text-transparent tabular-nums">
          {current.level}
        </p>
        <p className="mt-1 text-lg font-bold">{current.title}</p>
        <p className="mt-1 text-sm text-white/60">{current.xp.toLocaleString("es-MX")} XP acumulados</p>
        {current.level === LOOT_EARLY_ACCESS_LEVEL && (
          <p className="mt-3 rounded-xl border border-violet-400/40 bg-violet-400/10 px-3 py-2 text-xs text-violet-200">
            Desbloqueaste el acceso anticipado VIP de Hora de Loot: reclamas antes de la apertura pública.
          </p>
        )}
        <button type="button" onClick={dismiss} className="mt-5 w-full rounded-full bg-gold px-4 py-2.5 text-sm font-bold text-ink hover:brightness-110" autoFocus>
          ¡Vamos!
        </button>
      </div>
    </div>,
    document.body,
  );
}

async function ack(ids: { levels: string[]; badges: string[] }) {
  await fetch("/api/me/celebrations", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(ids) }).catch(() => undefined);
}
