"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ExternalLink, Loader2 } from "lucide-react";
import { QrCameraScanner } from "@/components/qr/QrCameraScanner";
import { counterCodeFromScan } from "@/components/CounterCodeInput";
import { Panel, btn, input } from "@/components/ui";

/** In-app destinations a scanned QR may open directly. */
const SAFE_PREFIXES = ["/checkout/", "/u/", "/@", "/carta/", "/comprar/", "/loot/", "/bounties/", "/intercambios/", "/subastas/", "/pedidos/"];

type Outcome =
  | { kind: "navigate"; href: string; label: string }
  | { kind: "counter"; code: string; staff: boolean }
  | { kind: "external"; url: string }
  | { kind: "unknown"; text: string };

export function resolveScan(raw: string, origin: string, staff: boolean): Outcome {
  const text = raw.trim();
  if (/^TCGMTY:(DEPOSIT|PICKUP):/i.test(text)) return { kind: "counter", code: counterCodeFromScan(text), staff };
  if (/^(DEP|RET|BDP|BRT|TDP|TRT)-[A-Z0-9]+$/i.test(text)) return { kind: "counter", code: text.toUpperCase(), staff };
  if (/^@[a-z0-9_-]{3,32}$/i.test(text)) return { kind: "navigate", href: `/${text.toLowerCase()}`, label: `Carpeta ${text.toLowerCase()}` };
  try {
    const url = new URL(text);
    const sameApp = url.origin === origin || /(^|\.)tcgmty\.mx$/i.test(url.hostname);
    if (sameApp && SAFE_PREFIXES.some((p) => url.pathname.startsWith(p))) {
      const href = `${url.pathname}${url.search}`;
      const label = url.pathname.startsWith("/checkout/")
        ? "Pago en mesa (QR de carpeta)"
        : url.pathname.startsWith("/@") || url.pathname.startsWith("/u/")
          ? "Carpeta pública"
          : "Página de TCG MTY";
      return { kind: "navigate", href, label };
    }
    if (url.protocol === "https:" || url.protocol === "http:") return { kind: "external", url: url.toString() };
  } catch {
    // Not a URL: fall through.
  }
  return { kind: "unknown", text };
}

export function ScanRouter({ staff }: { staff: boolean }) {
  const router = useRouter();
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [manual, setManual] = useState("");
  const [navigating, setNavigating] = useState(false);

  function handle(raw: string) {
    const result = resolveScan(raw, window.location.origin, staff);
    setOutcome(result);
    if (result.kind === "navigate") {
      setNavigating(true);
      router.push(result.href);
    } else if (result.kind === "counter" && result.staff) {
      setNavigating(true);
      router.push(`/mostrador?code=${encodeURIComponent(result.code)}`);
    }
  }

  return (
    <div className="space-y-4">
      <Panel className="p-5">
        <QrCameraScanner onResult={handle} label="Abrir cámara" autoStart={false} />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (manual.trim()) handle(manual);
          }}
          className="mt-4 flex gap-2"
        >
          <input value={manual} onChange={(e) => setManual(e.target.value)} placeholder="…o pega un enlace, @usuario o código" className={input} aria-label="Código o enlace manual" />
          <button type="submit" disabled={!manual.trim()} className={btn.secondary}>
            Abrir
          </button>
        </form>
      </Panel>

      {outcome && (
        <Panel className="p-5">
          {outcome.kind === "navigate" && (
            <p className="flex items-center gap-2 text-sm">
              {navigating && <Loader2 className="size-4 animate-spin text-gold" />} Abriendo {outcome.label}…
            </p>
          )}
          {outcome.kind === "counter" &&
            (outcome.staff ? (
              <p className="flex items-center gap-2 text-sm">
                <Loader2 className="size-4 animate-spin text-gold" /> Abriendo {outcome.code} en el mostrador…
              </p>
            ) : (
              <p className="text-sm text-white/70">
                <strong className="font-mono">{outcome.code}</strong> es un código de depósito o retiro: muéstralo al staff de la tienda para que lo escanee en el mostrador.
              </p>
            ))}
          {outcome.kind === "external" && (
            <div className="space-y-3 text-sm">
              <p className="flex items-start gap-2 text-amber-200">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" /> Este QR apunta fuera de TCG MTY. Verifica el enlace antes de abrirlo y nunca pagues fuera de la app.
              </p>
              <p className="font-mono text-xs break-all text-white/60">{outcome.url}</p>
              <a href={outcome.url} target="_blank" rel="noopener noreferrer nofollow" className={btn.secondary}>
                <ExternalLink className="size-4" /> Abrir de todos modos
              </a>
            </div>
          )}
          {outcome.kind === "unknown" && (
            <p className="text-sm text-white/70">
              No reconocemos este QR: <span className="font-mono break-all text-white/50">{outcome.text.slice(0, 200)}</span>
            </p>
          )}
        </Panel>
      )}
    </div>
  );
}
