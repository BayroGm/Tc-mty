"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type BarcodeDetectorLike = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };
type BarcodeDetectorCtor = new (opts: { formats: string[] }) => BarcodeDetectorLike;

/** Native BarcodeDetector camera scanning for the counter consoles. */
export function useQrScanner(onCode: (value: string) => void) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [scanning, setScanning] = useState(false);
  const [supported, setSupported] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const id = setTimeout(() => setSupported("BarcodeDetector" in window && Boolean(navigator.mediaDevices)), 0);
    return () => clearTimeout(id);
  }, []);

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setScanning(false);
  }, []);

  useEffect(() => stop, [stop]);

  const start = useCallback(async () => {
    const Detector = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
    if (!Detector) return;
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      streamRef.current = stream;
      setScanning(true);
      const detector = new Detector({ formats: ["qr_code"] });
      requestAnimationFrame(async function tick() {
        const video = videoRef.current;
        if (!streamRef.current) return;
        if (!video) {
          requestAnimationFrame(tick);
          return;
        }
        if (video.srcObject !== stream) {
          video.srcObject = stream;
          await video.play().catch(() => undefined);
        }
        if (video.readyState >= 2) {
          const codes = await detector.detect(video).catch(() => []);
          if (codes[0]?.rawValue) {
            stop();
            onCode(codes[0].rawValue);
            return;
          }
        }
        requestAnimationFrame(tick);
      });
    } catch {
      setError("No se pudo acceder a la cámara. Escribe el código manualmente.");
      stop();
    }
  }, [onCode, stop]);

  return { videoRef, scanning, supported, error, start, stop };
}
