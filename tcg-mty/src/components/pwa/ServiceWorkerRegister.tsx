"use client";

import { useEffect, useState } from "react";
import { RefreshCw, WifiOff, X } from "lucide-react";

/**
 * Registers /sw.js in production, offers a one-tap update when a new version is waiting and shows
 * a small banner while the device is offline.
 */
export function ServiceWorkerRegister() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
  const [offline, setOffline] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const sync = () => setOffline(!navigator.onLine);
    const initial = setTimeout(sync, 0);
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      clearTimeout(initial);
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    let reloading = false;
    const onControllerChange = () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    let interval: ReturnType<typeof setInterval> | undefined;
    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((registration) => {
        const track = (worker: ServiceWorker | null) => {
          if (!worker) return;
          worker.addEventListener("statechange", () => {
            if (worker.state === "installed" && navigator.serviceWorker.controller) setWaiting(worker);
          });
        };
        if (registration.waiting && navigator.serviceWorker.controller) setWaiting(registration.waiting);
        registration.addEventListener("updatefound", () => track(registration.installing));
        interval = setInterval(() => registration.update().catch(() => undefined), 60 * 60_000);
      })
      .catch((error) => console.warn("[pwa] No se pudo registrar el service worker:", error));

    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      if (interval) clearInterval(interval);
    };
  }, []);

  return (
    <>
      {offline && (
        <div role="status" className="fixed inset-x-0 top-12 z-[60] flex items-center justify-center gap-2 bg-amber-500/95 px-3 py-1.5 text-xs font-semibold text-ink">
          <WifiOff className="size-3.5" /> Sin conexión: los pagos, pujas y reclamos se reanudan al volver la señal.
        </div>
      )}
      {waiting && !dismissed && (
        <div role="status" className="fixed inset-x-3 bottom-24 z-[65] mx-auto flex max-w-sm items-center gap-2 rounded-2xl border border-gold/40 bg-panel-2/95 p-3 text-sm shadow-2xl shadow-black/60 backdrop-blur-xl lg:bottom-6">
          <RefreshCw className="size-4 shrink-0 text-gold" />
          <span className="flex-1">Hay una nueva versión de TCG MTY.</span>
          <button type="button" onClick={() => waiting.postMessage({ type: "SKIP_WAITING" })} className="rounded-full bg-gold px-3 py-1 text-xs font-bold text-ink">
            Actualizar
          </button>
          <button type="button" onClick={() => setDismissed(true)} aria-label="Cerrar" className="rounded-full p-1 text-white/60 hover:text-white">
            <X className="size-4" />
          </button>
        </div>
      )}
    </>
  );
}
