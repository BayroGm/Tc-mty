"use client";

import { useEffect, useState } from "react";

function format(ms: number) {
  if (ms <= 0) return "expirado";
  const totalMinutes = Math.floor(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const days = Math.floor(hours / 24);
  if (days >= 1) return `${days} d ${hours % 24} h`;
  if (hours >= 1) return `${hours} h ${totalMinutes % 60} min`;
  const seconds = Math.floor((ms % 60000) / 1000);
  return `${totalMinutes}:${String(seconds).padStart(2, "0")} min`;
}

export function Countdown({ to, className = "" }: { to: string; className?: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, []);
  const remaining = now === null ? null : new Date(to).getTime() - now;
  return (
    <span className={`font-mono tabular-nums ${remaining !== null && remaining <= 0 ? "text-rose-300" : ""} ${className}`} suppressHydrationWarning>
      {remaining === null ? "—" : format(remaining)}
    </span>
  );
}
