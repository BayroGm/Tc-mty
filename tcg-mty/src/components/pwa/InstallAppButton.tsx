"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Download, Share } from "lucide-react";
import { btn } from "@/components/ui";

type BeforeInstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

type Mode = "unknown" | "installed" | "prompt" | "ios" | "manual";

export function InstallAppButton() {
  const [mode, setMode] = useState<Mode>("unknown");
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const initial = setTimeout(() => setMode(standalone ? "installed" : ios ? "ios" : "manual"), 0);
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
      setMode("prompt");
    };
    const onInstalled = () => {
      setDeferred(null);
      setMode("installed");
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      clearTimeout(initial);
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (mode === "installed") {
    return (
      <p className="inline-flex items-center gap-1.5 text-sm text-emerald-300">
        <CheckCircle2 className="size-4" /> Ya usas TCG MTY como app.
      </p>
    );
  }
  if (mode === "prompt" && deferred) {
    return (
      <button
        type="button"
        className={btn.primary}
        onClick={async () => {
          await deferred.prompt();
          const choice = await deferred.userChoice;
          setDeferred(null);
          setMode(choice.outcome === "accepted" ? "installed" : "manual");
        }}
      >
        <Download className="size-4" /> Instalar app
      </button>
    );
  }
  if (mode === "ios") {
    return (
      <p className="text-xs text-white/65">
        En iPhone: toca <Share className="inline size-3.5 align-text-bottom" /> <strong>Compartir</strong> en Safari y elige <strong>“Agregar a inicio”</strong>.
      </p>
    );
  }
  if (mode === "manual") {
    return <p className="text-xs text-white/55">Abre el menú de tu navegador (⋮) y elige “Instalar app” o “Agregar a la pantalla principal”.</p>;
  }
  return null;
}
