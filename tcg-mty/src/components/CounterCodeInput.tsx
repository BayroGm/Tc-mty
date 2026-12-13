"use client";

import { Camera, CameraOff, Loader2, ScanLine, Search } from "lucide-react";
import { useQrScanner } from "@/components/useQrScanner";
import { Panel, btn, input } from "@/components/ui";

/** Code field + optional camera scanner shared by the counter tabs. */
export function CounterCodeInput({
  code,
  onCode,
  onSubmit,
  pending,
  placeholder,
}: {
  code: string;
  onCode: (v: string) => void;
  onSubmit: (v: string) => void;
  pending: boolean;
  placeholder: string;
}) {
  const { videoRef, scanning, supported, error, start, stop } = useQrScanner((value) => {
    onCode(value);
    onSubmit(value);
  });
  return (
    <Panel className="p-4 sm:p-5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(code);
        }}
        className="flex gap-2"
      >
        <div className="relative flex-1">
          <ScanLine className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-white/35" />
          <input value={code} onChange={(e) => onCode(e.target.value.toUpperCase())} placeholder={placeholder} className={`${input} pl-10 font-mono tracking-wider`} autoFocus />
        </div>
        <button type="submit" disabled={pending || !code} className={btn.primary}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
          <span className="hidden sm:inline">Buscar</span>
        </button>
        {supported && (
          <button type="button" onClick={scanning ? stop : start} className={btn.secondary} aria-label="Escanear QR">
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
      {error && <p className="mt-2 text-sm text-rose-300">{error}</p>}
    </Panel>
  );
}
