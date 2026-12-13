"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Camera, CameraOff, Loader2, SwitchCamera } from "lucide-react";
import { btn } from "@/components/ui";

type DetectedBarcode = { rawValue: string };
type BarcodeDetectorInstance = { detect: (source: CanvasImageSource) => Promise<DetectedBarcode[]> };
type BarcodeDetectorStatic = {
  new (options: { formats: string[] }): BarcodeDetectorInstance;
  getSupportedFormats?: () => Promise<string[]>;
};
type Html5QrcodeInstance = {
  start: (camera: { facingMode: string }, config: { fps: number; qrbox: { width: number; height: number }; aspectRatio?: number }, onSuccess: (text: string) => void, onError: () => void) => Promise<null>;
  stop: () => Promise<void>;
  clear: () => void;
  isScanning: boolean;
};

type Engine = "native" | "fallback";
type Status = "idle" | "starting" | "scanning" | "error";

async function nativeDetector(): Promise<BarcodeDetectorInstance | null> {
  const Detector = (globalThis as unknown as { BarcodeDetector?: BarcodeDetectorStatic }).BarcodeDetector;
  if (!Detector) return null;
  try {
    const formats = (await Detector.getSupportedFormats?.()) ?? ["qr_code"];
    return formats.includes("qr_code") ? new Detector({ formats: ["qr_code"] }) : null;
  } catch {
    return null;
  }
}

function cameraError(error: unknown) {
  const name = error instanceof Error ? error.name : typeof error === "string" ? error : "";
  if (/NotAllowed|Permission/i.test(name) || /permission/i.test(String(error))) return "Permite el acceso a la cámara en tu navegador para escanear.";
  if (/NotFound|Overconstrained/i.test(name)) return "No encontramos una cámara en este dispositivo.";
  if (/NotReadable/i.test(name)) return "La cámara está en uso por otra app. Ciérrala e intenta de nuevo.";
  if (typeof window !== "undefined" && !window.isSecureContext) return "La cámara solo funciona en HTTPS.";
  return "No se pudo iniciar la cámara. Escribe el código manualmente.";
}

/**
 * Camera QR scanner for the counter (STORE_STAFF) and for players at the table.
 * Uses the native BarcodeDetector when available (Chrome/Android) and falls back to html5-qrcode
 * (iOS Safari, Firefox). Calls onResult once per scan session, then stops the camera.
 */
export function QrCameraScanner({
  onResult,
  label = "Escanear QR",
  autoStart = false,
  className = "",
}: {
  onResult: (value: string) => void;
  label?: string;
  autoStart?: boolean;
  className?: string;
}) {
  const regionId = `qr-region-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const frameRef = useRef<number | null>(null);
  const fallbackRef = useRef<Html5QrcodeInstance | null>(null);
  const doneRef = useRef(false);
  const onResultRef = useRef(onResult);
  const [engine, setEngine] = useState<Engine | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [facing, setFacing] = useState<"environment" | "user">("environment");

  useEffect(() => {
    onResultRef.current = onResult;
  }, [onResult]);

  const stop = useCallback(async () => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    const fallback = fallbackRef.current;
    fallbackRef.current = null;
    if (fallback?.isScanning) await fallback.stop().catch(() => undefined);
    fallback?.clear();
    setStatus((s) => (s === "error" ? s : "idle"));
  }, []);

  const deliver = useCallback(
    (raw: string) => {
      const value = raw.trim();
      if (!value || doneRef.current) return;
      doneRef.current = true;
      navigator.vibrate?.(60);
      void stop();
      onResultRef.current(value);
    },
    [stop],
  );

  const start = useCallback(
    async (mode: "environment" | "user" = facing) => {
      await stop();
      doneRef.current = false;
      setError(null);
      setStatus("starting");
      if (!navigator.mediaDevices?.getUserMedia) {
        setError(cameraError(new Error("NotFound")));
        setStatus("error");
        return;
      }
      const detector = await nativeDetector();
      if (detector) {
        setEngine("native");
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: mode }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
          streamRef.current = stream;
          setStatus("scanning");
          let last = 0;
          const tick = async (t: number) => {
            if (!streamRef.current || doneRef.current) return;
            const video = videoRef.current;
            if (video && video.srcObject !== stream) {
              video.srcObject = stream;
              await video.play().catch(() => undefined);
            }
            if (video && video.readyState >= 2 && t - last > 120) {
              last = t;
              const codes = await detector.detect(video).catch(() => [] as DetectedBarcode[]);
              if (codes[0]?.rawValue) return deliver(codes[0].rawValue);
            }
            frameRef.current = requestAnimationFrame(tick);
          };
          frameRef.current = requestAnimationFrame(tick);
        } catch (e) {
          await stop();
          setError(cameraError(e));
          setStatus("error");
        }
        return;
      }

      setEngine("fallback");
      try {
        const { Html5Qrcode } = await import("html5-qrcode");
        await new Promise((r) => requestAnimationFrame(r));
        const scanner = new Html5Qrcode(regionId, { verbose: false }) as unknown as Html5QrcodeInstance;
        fallbackRef.current = scanner;
        await scanner.start({ facingMode: mode }, { fps: 10, qrbox: { width: 220, height: 220 }, aspectRatio: 1.333 }, deliver, () => undefined);
        setStatus("scanning");
      } catch (e) {
        await stop();
        setError(cameraError(e));
        setStatus("error");
      }
    },
    [deliver, facing, regionId, stop],
  );

  useEffect(() => {
    if (!autoStart) return;
    const id = setTimeout(() => void start(), 0);
    return () => clearTimeout(id);
  }, [autoStart, start]);

  useEffect(
    () => () => {
      void stop();
    },
    [stop],
  );

  const active = status === "scanning" || status === "starting";

  return (
    <div className={className}>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => (active ? void stop() : void start())} className={active ? btn.secondary : btn.primary} aria-pressed={active}>
          {status === "starting" ? <Loader2 className="size-4 animate-spin" /> : active ? <CameraOff className="size-4" /> : <Camera className="size-4" />}
          {active ? "Detener cámara" : label}
        </button>
        {active && (
          <button
            type="button"
            onClick={() => {
              const next = facing === "environment" ? "user" : "environment";
              setFacing(next);
              void start(next);
            }}
            className={btn.ghost}
            aria-label="Cambiar de cámara"
          >
            <SwitchCamera className="size-4" />
          </button>
        )}
      </div>

      <div className={active ? "relative mt-3 overflow-hidden rounded-2xl bg-black" : "hidden"}>
        {engine === "native" && <video ref={videoRef} className="aspect-video w-full object-cover" muted playsInline aria-label="Vista de la cámara" />}
        <div id={regionId} className={engine === "fallback" ? "w-full [&_video]:!w-full" : "hidden"} />
        {engine === "native" && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <div className="size-44 rounded-2xl border-2 border-gold/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
          </div>
        )}
        <p className="absolute inset-x-0 bottom-2 text-center text-[11px] text-white/80">Apunta al código QR</p>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-rose-300">
          {error}
        </p>
      )}
    </div>
  );
}
