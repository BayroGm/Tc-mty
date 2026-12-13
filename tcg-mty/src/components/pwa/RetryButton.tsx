"use client";

import { useEffect } from "react";
import { RefreshCw } from "lucide-react";
import { btn } from "@/components/ui";

/** Reloads when the network comes back (or on tap). */
export function RetryButton() {
  useEffect(() => {
    const back = () => window.location.reload();
    window.addEventListener("online", back);
    return () => window.removeEventListener("online", back);
  }, []);
  return (
    <button type="button" onClick={() => window.location.reload()} className={`${btn.primary} mt-6`}>
      <RefreshCw className="size-4" /> Reintentar
    </button>
  );
}
