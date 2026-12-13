"use client";

import { Loader2, ScanLine, Search } from "lucide-react";
import { QrCameraScanner } from "@/components/qr/QrCameraScanner";
import { Panel, btn, input } from "@/components/ui";

/** Ticket QRs encode `TCGMTY:DEPOSIT|PICKUP:<code>`; the counter only needs the code itself. */
export function counterCodeFromScan(raw: string) {
  const value = raw.trim().toUpperCase();
  return value.match(/^TCGMTY:(?:DEPOSIT|PICKUP):(.+)$/)?.[1] ?? value;
}

/** Code field + camera scanner shared by the counter tabs (pedidos, bounties, intercambios). */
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
      </form>
      <QrCameraScanner
        className="mt-3"
        label="Escanear con cámara"
        onResult={(raw) => {
          const value = counterCodeFromScan(raw);
          onCode(value);
          onSubmit(value);
        }}
      />
    </Panel>
  );
}
