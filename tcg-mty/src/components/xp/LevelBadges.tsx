import { BADGES, BADGE_ORDER, levelProgress, levelTitle, type BadgeName } from "@/lib/xp-rules";

export function LevelPill({ level, className = "" }: { level: number; className?: string }) {
  const legend = level >= 10;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-black tracking-wider uppercase tabular-nums ${
        legend ? "border-amber-300/60 bg-gradient-to-r from-amber-300/25 to-violet-400/25 text-amber-100" : "border-gold/40 bg-gold/10 text-gold"
      } ${className}`}
      title={levelTitle(level)}
    >
      Nv {level}
    </span>
  );
}

export function XpBar({ xp, compact = false }: { xp: number; compact?: boolean }) {
  const p = levelProgress(xp);
  return (
    <div>
      {!compact && (
        <div className="mb-1.5 flex items-end justify-between gap-2">
          <p className="text-sm font-semibold">
            Nivel {p.level} <span className="text-white/45">· {levelTitle(p.level)}</span>
          </p>
          <p className="text-xs text-white/55 tabular-nums">
            {p.next === null ? `${xp.toLocaleString("es-MX")} XP · nivel máximo` : `${p.into.toLocaleString("es-MX")} / ${(p.next - p.floor).toLocaleString("es-MX")} XP`}
          </p>
        </div>
      )}
      <div className="h-2.5 overflow-hidden rounded-full bg-white/[0.07]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.pct} aria-label={`Progreso al nivel ${p.level + 1}`}>
        <div className="h-full rounded-full bg-gradient-to-r from-gold via-amber-300 to-mana transition-[width] duration-700" style={{ width: `${p.pct}%` }} />
      </div>
      {!compact && p.next !== null && <p className="mt-1 text-[11px] text-white/45">Te faltan {p.toNext.toLocaleString("es-MX")} XP para el nivel {p.level + 1}.</p>}
    </div>
  );
}

export function BadgeChip({ badge, showPerk = false }: { badge: BadgeName; showPerk?: boolean }) {
  const meta = BADGES[badge];
  return (
    <span className={`inline-flex flex-col rounded-xl border px-2.5 py-1.5 ${meta.tone}`} title={`${meta.description} ${meta.perk}`}>
      <span className="text-xs font-bold">
        {meta.emoji} {meta.label}
      </span>
      {showPerk && <span className="mt-0.5 text-[10px] font-normal opacity-80">{meta.perk}</span>}
    </span>
  );
}

export function BadgeRow({ badges, showPerk = false, empty }: { badges: readonly BadgeName[]; showPerk?: boolean; empty?: string }) {
  const sorted = BADGE_ORDER.filter((b) => badges.includes(b));
  if (!sorted.length) return empty ? <p className="text-xs text-white/45">{empty}</p> : null;
  return (
    <div className="flex flex-wrap gap-2">
      {sorted.map((b) => (
        <BadgeChip key={b} badge={b} showPerk={showPerk} />
      ))}
    </div>
  );
}

/** Full catalogue with locked/unlocked state, used on /perfil. */
export function BadgeCatalogue({ owned }: { owned: readonly BadgeName[] }) {
  return (
    <ul className="grid gap-2 sm:grid-cols-2">
      {BADGE_ORDER.map((b) => {
        const meta = BADGES[b];
        const has = owned.includes(b);
        return (
          <li key={b} className={`rounded-xl border p-3 ${has ? meta.tone : "border-line bg-white/[0.02] text-white/45"}`}>
            <p className="text-sm font-bold">
              <span className={has ? "" : "grayscale"}>{meta.emoji}</span> {meta.label} {has ? "" : "· bloqueada"}
            </p>
            <p className="mt-0.5 text-[11px] opacity-85">{meta.description}</p>
            <p className="mt-1 text-[11px] font-medium">Beneficio: {meta.perk}</p>
          </li>
        );
      })}
    </ul>
  );
}
