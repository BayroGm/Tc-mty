"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Returns "now" in server time. The offset is measured from the last serverNow the client received,
 * so countdowns stay in sync even when the device clock is off by minutes.
 */
export function useServerNow(serverNowIso: string, tickMs = 250) {
  const offset = useRef(0);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    offset.current = new Date(serverNowIso).getTime() - Date.now();
  }, [serverNowIso]);
  useEffect(() => {
    const tick = () => setNow(Date.now() + offset.current);
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, tickMs);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [tickMs]);
  return now;
}

export function formatClock(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const hms = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return days > 0 ? `${days}d ${hms}` : hms;
}
