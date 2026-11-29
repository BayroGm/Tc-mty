"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Camera, CameraOff, CheckCircle2, KeyRound, Loader2, PackageCheck, ScanLine, Search, XCircle } from "lucide-react";
import { confirmDeposit, confirmPickup, lookupCounterCode } from "@/lib/actions";
import { formatMXN } from "@/lib/config";
import { CardImage } from "@/components/CardImage";
import { ConditionBadge, FinishBadge, GameBadge, LanguageBadge, OrderStatusBadge } from "@/components/CardBadges";
import { Panel, btn, input } from "@/components/ui";

type Lookup = Awaited<ReturnType<typeof lookupCounterCode>>;
type FoundOrder = Extract<Lookup, { ok: true }>;

type BarcodeDetectorLike = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };
type BarcodeDetectorCtor = new (opts: { formats: string[] }) => BarcodeDetectorLike;

export function CounterConsole({ initialCode }: { initialCode: string }) {
  const [code, setCode] = useState(initialCode);
  const [found, setFound] = useState<FoundOrder | null>(null);
  const [pin, setPin] = useState("");
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const [scanning, setScanning] = useState(false);
  const [scanSupported, setScanSupported] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const lookup = useCallback((value: string) => {
    if (!value.trim()) return;
    setFeedback(null);
    setPin("");
    startTransition(async () => {
      const res = await lookupCounterCode(value);
      if (res.ok) setFound(res);
      else {
        setFound(null);
        setFeedback({ ok: false, message: res.message });
      }
    });
  }, []);

  useEffect(() => {
    setScanSupported(typeof window !== "undefined" && "BarcodeDetector" in window && !!navigator.mediaDevices);
    if (initialCode) lookup(initialCode);
  }, [initialCode, lookup]);

  const stopScan = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setScanning(false);
  }, []);

  useEffect(() => stopScan, [stopScan]);

  async function startScan() {
    const Detector = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
    if (!Detector) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      streamRef.current = stream;
      setScanning(true);
      const detector = new Detector({ formats: ["qr_code"] });
      requestAnimationFrame(async function tick() {
        const video = videoRef.current;
        if (!streamRef.current || !video) return;
        if (video.srcObject !== stream) {
          video.srcObject = stream;
          await video.play().catch(() => undefined);
        }
        if (video.readyState >= 2) {
          const codes = await detector.detect(video).catch(() => []);
          if (codes[0]?.rawValue) {
            setCode(codes[0].rawValue);
            stopScan();
            lookup(codes[0].rawValue);
            return;
          }
        }
        requestAnimationFrame(tick);
      });
    } catch {
      setFeedback({ ok: false, message: "No se pudo acceder a la cámara. Escribe el código manualmente." });
      stopScan();
    }
  }

  function doDeposit() {
    if (!found) return;
    startTransition(async () => {
      const res = await confirmDeposit(found.order.id);
      setFeedback(res);
      if (res.ok) setFound({ ...found, order: { ...found.order, status: "READY_FOR_PICKUP" } });
    });
  }

  function doPickup() {
    if (!found) return;
    startTransition(async () => {
      const res = await confirmPickup(found.order.id, pin);
      setFeedback(res);
      if (res.ok) setFound({ ...found, order: { ...found.order, status: "COMPLETED", pickedUp: true } });
    });
  }

  const o = found?.order;
  const expectsDeposit = o?.status === "ESCROW_HELD";
  const autoReleasedWaiting = o?.status === "COMPLETED" && o.releaseReason === "AUTO_EXPIRY" && !o.pickedUp;
  const expectsPickup = o?.status === "READY_FOR_PICKUP" || autoReleasedWaiting;

  return (
    <div className="space-y-4">
      <Panel className="p-4 sm:p-5">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            lookup(code);
          }}
          className="flex gap-2"
        >
          <div className="relative flex-1">
            <ScanLine className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-white/35" />
            <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="DEP-XXXXXX o RET-XXXXXX" className={`${input} pl-10 font-mono tracking-wider`} autoFocus />
          </div>
          <button type="submit" disabled={pending || !code} className={btn.primary}>
            {pending && !found ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
            <span className="hidden sm:inline">Buscar</span>
          </button>
          {scanSupported && (
            <button type="button" onClick={scanning ? stopScan : startScan} className={btn.secondary} aria-label="Escanear QR">
              {scanning ? <CameraOff className="size-4" /> : <Camera className="size-4" />}
            </button>
          )}
        </form>
        {scanning && (
          <div className="relative mt-4 overflow-hidden rounded-xl bg-black">
            <video ref={videoRef} className="aspect-video w-full object-cover" muted playsInline />
            <div className="pointer-events-none absolute inset-0 m-auto size-40 rounded-2xl border-2 border-gold/80" />
          </div>
        )}
        {!scanSupported && <p className="mt-2 text-[11px] text-white/35">Tu navegador no soporta escaneo nativo de QR; escribe el código impreso bajo el QR.</p>}
      </Panel>

      {feedback && (
        <div className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-sm ${feedback.ok ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-100" : "border-rose-400/30 bg-rose-500/10 text-rose-100"}`}>
          {feedback.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" /> : <XCircle className="mt-0.5 size-4 shrink-0" />}
          {feedback.message}
        </div>
      )}

      {o && found && (
        <Panel className="p-4 sm:p-5">
          <div className="flex gap-4">
            <CardImage src={o.imageUrl} alt={o.cardName} foil={o.finish === "FOIL"} className="w-24 shrink-0 sm:w-28" />
            <div className="min-w-0 flex-1">
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <OrderStatusBadge status={o.status} />
                <span className="font-mono text-xs text-white/45">{o.code}</span>
              </div>
              <p className="text-lg font-bold">{o.cardName}</p>
              <p className="text-xs text-white/45">{o.setName}</p>
              <div className="mt-2 flex flex-wrap gap-1">
                <GameBadge game={o.game} />
                <ConditionBadge condition={o.condition} />
                <FinishBadge finish={o.finish} game={o.game} />
                <LanguageBadge language={o.language} />
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                <dt className="text-white/45">Vendedor</dt>
                <dd className="text-right font-medium">{o.sellerName}</dd>
                <dt className="text-white/45">Comprador</dt>
                <dd className="text-right font-medium">{o.buyerName}</dd>
                <dt className="text-white/45">En Escrow</dt>
                <dd className="text-right font-medium tabular-nums">{formatMXN(o.amountCents)}</dd>
                <dt className="text-white/45">Se libera al vendedor</dt>
                <dd className="text-right font-medium tabular-nums text-emerald-300">{formatMXN(o.amountCents - o.feeCents)}</dd>
              </dl>
            </div>
          </div>

          {expectsDeposit && (
            <div className="mt-5 border-t border-line pt-4">
              {found.kind === "PICKUP" ? (
                <p className="text-sm text-amber-200">Este es un código de retiro, pero el vendedor aún no ha depositado la carta.</p>
              ) : (
                <>
                  <p className="mb-3 text-sm text-white/65">Revisa que la carta coincida con la descripción (nombre, edición, condición, idioma y acabado) antes de recibirla.</p>
                  <button type="button" onClick={doDeposit} disabled={pending} className={`${btn.primary} w-full py-3`}>
                    {pending ? <Loader2 className="size-4 animate-spin" /> : <PackageCheck className="size-4" />}
                    Recibir carta · Marcar “Listo para recoger”
                  </button>
                </>
              )}
            </div>
          )}

          {expectsPickup && (
            <div className="mt-5 border-t border-line pt-4">
              {found.kind === "DEPOSIT" ? (
                <p className="text-sm text-sky-200">Carta ya recibida. Espera al comprador con su QR de retiro (RET-…).</p>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    doPickup();
                  }}
                >
                  <label className="mb-2 block text-sm text-white/65">Pide al comprador su PIN de 4 dígitos y entrégale la carta:</label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <KeyRound className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-white/35" />
                      <input
                        value={pin}
                        onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                        inputMode="numeric"
                        placeholder="••••"
                        className={`${input} pl-10 font-mono text-lg tracking-[0.5em]`}
                      />
                    </div>
                    <button type="submit" disabled={pending || pin.length !== 4} className={btn.primary}>
                      {pending ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
                      Entregar
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {o.status === "COMPLETED" && !autoReleasedWaiting && (
            <p className="mt-5 border-t border-line pt-4 text-sm text-emerald-200">Pedido completado. El pago fue liberado al vendedor (−{o.feeRateBps / 100}% comisión).</p>
          )}
          {autoReleasedWaiting && <p className="mt-3 text-xs text-sky-200">El Escrow ya se liberó al vendedor por vencimiento; solo valida el PIN para entregar.</p>}
          {o.status === "CANCELLED" && <p className="mt-5 border-t border-line pt-4 text-sm text-white/55">Pedido cancelado. No entregar.</p>}
        </Panel>
      )}
    </div>
  );
}
