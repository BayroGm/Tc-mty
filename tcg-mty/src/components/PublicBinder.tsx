"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeftRight, Check, Loader2, Search, ShoppingCart, X } from "lucide-react";
import { addManyToCart } from "@/lib/cart-actions";
import { GAME_LABEL, GAMES, formatMXN } from "@/lib/config";
import { CardImage } from "@/components/CardImage";
import { ConditionBadge, FinishBadge, LanguageBadge } from "@/components/CardBadges";
import { btn, input } from "@/components/ui";

export type BinderCardView = {
  id: string;
  name: string;
  setName: string;
  setCode: string;
  game: string;
  imageUrl: string;
  condition: string;
  language: string;
  finish: string;
  priceCents: number;
  quantity: number;
  storeName: string;
  official: boolean;
};

type Viewer = { signedIn: boolean; isOwner: boolean; canTrade: boolean };

const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

export function PublicBinder({ handle, cards, viewer }: { handle: string; cards: BinderCardView[]; viewer: Viewer }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [game, setGame] = useState<string>("ALL");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const games = useMemo(() => GAMES.filter((g) => cards.some((c) => c.game === g)), [cards]);
  const visible = useMemo(() => {
    const q = normalize(query.trim());
    return cards.filter((c) => (game === "ALL" || c.game === game) && (!q || normalize(`${c.name} ${c.setName} ${c.setCode} ${GAME_LABEL[c.game] ?? c.game}`).includes(q)));
  }, [cards, query, game]);

  const chosen = cards.filter((c) => selected.has(c.id));
  const total = chosen.reduce((s, c) => s + c.priceCents, 0);
  const canAct = !viewer.isOwner;
  const callback = `/@${handle}`;

  function toggle(id: string) {
    setFeedback(null);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function requireLogin() {
    router.push(`/login?callbackUrl=${encodeURIComponent(callback)}`);
  }

  function addToCart() {
    if (!viewer.signedIn) return requireLogin();
    startTransition(async () => {
      const res = await addManyToCart(chosen.map((c) => ({ listingId: c.id, quantity: 1 })));
      setFeedback({ ok: res.ok, text: res.skipped && res.added ? `${res.message} (${res.skipped} no disponibles)` : res.message });
      if (res.ok) setSelected(new Set());
    });
  }

  function proposeTrade() {
    if (!viewer.signedIn) return requireLogin();
    const ids = chosen.filter((c) => !c.official).map((c) => c.id);
    router.push(`/intercambios/nuevo?con=${encodeURIComponent(handle)}${ids.length ? `&listings=${ids.join(",")}` : ""}`);
  }

  return (
    <div>
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <label className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-white/35" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Buscar en la carpeta de @${handle}…`} className={`${input} pl-10`} aria-label="Buscar por nombre, edición o juego" />
        </label>
        {games.length > 1 && (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por juego">
            {["ALL", ...games].map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGame(g)}
                className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${game === g ? "border-gold/60 bg-gold/15 text-gold" : "border-line text-white/60 hover:text-white"}`}
              >
                {g === "ALL" ? "Todos" : GAME_LABEL[g]}
              </button>
            ))}
          </div>
        )}
      </div>

      <p className="mb-3 text-xs text-white/45">
        {visible.length} de {cards.length} publicaciones
        {canAct && " · toca las cartas para seleccionarlas"}
      </p>

      {visible.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line p-8 text-center text-sm text-white/50">{cards.length ? "Ninguna carta coincide con tu búsqueda." : "Esta carpeta está vacía por ahora."}</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {visible.map((c) => {
            const isSelected = selected.has(c.id);
            return (
              <li key={c.id} className={`group relative rounded-2xl border bg-panel p-2.5 transition ${isSelected ? "border-gold/70 ring-2 ring-gold/30" : "border-line"}`}>
                {canAct ? (
                  <button type="button" onClick={() => toggle(c.id)} className="block w-full text-left" aria-pressed={isSelected} aria-label={`${isSelected ? "Quitar" : "Seleccionar"} ${c.name}`}>
                    <CardImage src={c.imageUrl} alt={c.name} foil={c.finish === "FOIL"} />
                  </button>
                ) : (
                  <Link href={`/carta/${c.id}`}>
                    <CardImage src={c.imageUrl} alt={c.name} foil={c.finish === "FOIL"} />
                  </Link>
                )}
                {isSelected && (
                  <span className="absolute top-4 right-4 grid size-7 place-items-center rounded-full bg-gold text-ink shadow-lg">
                    <Check className="size-4" />
                  </span>
                )}
                <Link href={`/carta/${c.id}`} className="mt-2 block truncate text-sm font-semibold hover:underline">
                  {c.name}
                </Link>
                <p className="truncate text-[11px] text-white/45">
                  {c.setName} · {c.setCode}
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  <ConditionBadge condition={c.condition} />
                  <LanguageBadge language={c.language} />
                  <FinishBadge finish={c.finish} game={c.game} />
                </div>
                <p className="mt-1.5 flex items-baseline justify-between gap-2">
                  <span className="font-bold tabular-nums">{formatMXN(c.priceCents)}</span>
                  <span className="text-[10px] text-white/40">{c.quantity > 1 ? `${c.quantity} disp.` : c.storeName}</span>
                </p>
              </li>
            );
          })}
        </ul>
      )}

      {canAct && chosen.length > 0 && (
        <div className="fixed inset-x-3 bottom-20 z-40 mx-auto max-w-2xl lg:bottom-5">
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-gold/40 bg-panel-2/95 p-3 shadow-2xl shadow-black/60 backdrop-blur-xl">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">
                {chosen.length} carta{chosen.length === 1 ? "" : "s"} · {formatMXN(total)}
              </p>
              {feedback && <p className={`text-xs ${feedback.ok ? "text-emerald-300" : "text-rose-300"}`}>{feedback.text}</p>}
            </div>
            <button type="button" onClick={() => setSelected(new Set())} className={btn.ghost} aria-label="Limpiar selección">
              <X className="size-4" />
            </button>
            {viewer.canTrade && (
              <button type="button" onClick={proposeTrade} disabled={pending} className={btn.secondary}>
                <ArrowLeftRight className="size-4" /> Trade + Cash
              </button>
            )}
            <button type="button" onClick={addToCart} disabled={pending} className={btn.primary}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : <ShoppingCart className="size-4" />} Al carrito
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
