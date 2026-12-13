import { MapPin, Sparkles, TrendingUp } from "lucide-react";
import { FOIL_LABEL, GAME_LABEL, GAME_STYLE, LANGUAGE_FLAG } from "@/lib/config";

const CONDITION_STYLE: Record<string, string> = {
  NM: "bg-emerald-400/15 text-emerald-300 ring-emerald-400/30",
  LP: "bg-sky-400/15 text-sky-300 ring-sky-400/30",
  MP: "bg-amber-400/15 text-amber-300 ring-amber-400/30",
  HP: "bg-rose-400/15 text-rose-300 ring-rose-400/30",
};

const base = "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold tracking-wide ring-1 ring-inset";

export function GameBadge({ game }: { game: string }) {
  return <span className={`${base} ${GAME_STYLE[game] ?? GAME_STYLE.MTG}`}>{GAME_LABEL[game] ?? game}</span>;
}

export function ConditionBadge({ condition }: { condition: string }) {
  return <span className={`${base} ${CONDITION_STYLE[condition] ?? CONDITION_STYLE.NM}`}>{condition}</span>;
}

export function FinishBadge({ finish, game = "MTG" }: { finish: string; game?: string }) {
  if (finish !== "FOIL") return <span className={`${base} bg-white/5 text-white/55 ring-white/10`}>Normal</span>;
  return (
    <span className={`${base} bg-fuchsia-400/10 ring-fuchsia-300/30`}>
      <Sparkles className="size-3 text-fuchsia-200" />
      <span className="foil-text">{(FOIL_LABEL[game] ?? "Foil").toUpperCase()}</span>
    </span>
  );
}

export function LanguageBadge({ language }: { language: string }) {
  return <span className={`${base} bg-white/5 text-white/70 ring-white/10`}>{LANGUAGE_FLAG[language] ?? language}</span>;
}

export function IndexedBadge({ indexPct }: { indexPct: number }) {
  return (
    <span className={`${base} bg-emerald-400/10 text-emerald-200 ring-emerald-300/25`} title="Precio indexado al precio USD de referencia y al tipo de cambio">
      <TrendingUp className="size-3" />
      USD {indexPct}%
    </span>
  );
}

export function StoreBadge({ name, zone }: { name: string; zone?: string }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1 text-[11px] text-white/55">
      <MapPin className="size-3 shrink-0 text-gold/80" />
      <span className="truncate">
        {name}
        {zone ? <span className="text-white/35"> · {zone}</span> : null}
      </span>
    </span>
  );
}

const STATUS_STYLE: Record<string, string> = {
  ESCROW_HELD: "bg-amber-400/15 text-amber-300 ring-amber-400/30",
  READY_FOR_PICKUP: "bg-sky-400/15 text-sky-300 ring-sky-400/30",
  COMPLETED: "bg-emerald-400/15 text-emerald-300 ring-emerald-400/30",
  CANCELLED: "bg-white/5 text-white/50 ring-white/10",
  DISPUTED: "bg-orange-400/15 text-orange-200 ring-orange-300/30",
  REQUESTED: "bg-amber-400/15 text-amber-300 ring-amber-400/30",
  PAID: "bg-emerald-400/15 text-emerald-300 ring-emerald-400/30",
  REJECTED: "bg-rose-400/15 text-rose-300 ring-rose-400/30",
  OPEN: "bg-gold/15 text-gold ring-gold/30",
  EXPIRED: "bg-white/5 text-white/50 ring-white/10",
  LIVE: "bg-rose-400/15 text-rose-200 ring-rose-300/30",
  SCHEDULED: "bg-violet-400/15 text-violet-200 ring-violet-300/30",
  ENDED: "bg-white/5 text-white/60 ring-white/10",
  SETTLED: "bg-emerald-400/15 text-emerald-300 ring-emerald-400/30",
  RESERVED: "bg-amber-400/15 text-amber-300 ring-amber-400/30",
  ACTIVE: "bg-gold/15 text-gold ring-gold/30",
  DRAFT: "bg-white/5 text-white/60 ring-white/10",
  OUTBID: "bg-white/5 text-white/50 ring-white/10",
  WON: "bg-emerald-400/15 text-emerald-300 ring-emerald-400/30",
  CLAIMED: "bg-sky-400/15 text-sky-300 ring-sky-400/30",
  PROPOSED: "bg-amber-400/15 text-amber-300 ring-amber-400/30",
  COUNTERED: "bg-amber-400/15 text-amber-300 ring-amber-400/30",
  AWAITING_DEPOSITS: "bg-sky-400/15 text-sky-300 ring-sky-400/30",
  READY_FOR_SWAP: "bg-emerald-400/15 text-emerald-300 ring-emerald-400/30",
  FAILED: "bg-rose-500/15 text-rose-300 ring-rose-400/30",
  LOCKED: "bg-violet-400/15 text-violet-300 ring-violet-400/30",
};

const STATUS_LABEL: Record<string, string> = {
  ESCROW_HELD: "Esperando depósito",
  READY_FOR_PICKUP: "Listo para recoger",
  COMPLETED: "Completado",
  CANCELLED: "Cancelado",
  DISPUTED: "En disputa",
  REQUESTED: "En proceso",
  PAID: "Pagado",
  REJECTED: "Rechazado",
  OPEN: "Activo",
  EXPIRED: "Expirado",
  LIVE: "En vivo",
  SCHEDULED: "Programada",
  ENDED: "Finalizada",
  SETTLED: "Pagada",
  RESERVED: "Apartado",
  ACTIVE: "Publicado",
  DRAFT: "Borrador",
  OUTBID: "Superada",
  WON: "Ganadora",
  CLAIMED: "Reclamado",
  PROPOSED: "Propuesto",
  COUNTERED: "Contraoferta",
  AWAITING_DEPOSITS: "Esperando depósitos",
  READY_FOR_SWAP: "Listo para intercambio",
  FAILED: "Fallido",
  LOCKED: "En custodia",
};

export function OrderStatusBadge({ status }: { status: string }) {
  return <span className={`${base} ${STATUS_STYLE[status] ?? STATUS_STYLE.CANCELLED}`}>{STATUS_LABEL[status] ?? status}</span>;
}

export const StatusBadge = OrderStatusBadge;
