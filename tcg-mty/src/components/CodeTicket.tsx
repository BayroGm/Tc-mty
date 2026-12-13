import type { ReactNode } from "react";
import { KeyRound } from "lucide-react";
import { qrPayload } from "@/lib/codes";
import { QrCode } from "@/components/QrCode";
import { Countdown } from "@/components/Countdown";
import { Panel } from "@/components/ui";

/** QR + printed code (+ PIN) the user shows at the store counter. */
export function CodeTicket({
  kind,
  code,
  title,
  pin,
  deadline,
  deadlineLabel,
  muted = false,
  children,
}: {
  kind: "DEPOSIT" | "PICKUP";
  code: string;
  title: string;
  pin?: string | null;
  deadline?: string | null;
  deadlineLabel?: string;
  muted?: boolean;
  children?: ReactNode;
}) {
  return (
    <Panel className={`p-4 ${kind === "PICKUP" ? "border-emerald-400/30" : "border-sky-400/30"}`}>
      <p className={`mb-3 text-xs font-semibold tracking-wider uppercase ${kind === "PICKUP" ? "text-emerald-300" : "text-sky-300"}`}>{title}</p>
      <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
        <div className="rounded-xl bg-white p-2">
          <QrCode value={qrPayload(kind, code)} size={150} muted={muted} />
        </div>
        <div className="min-w-0 flex-1 text-center sm:text-left">
          <p className="font-mono text-xl font-bold tracking-wider">{code}</p>
          {pin && (
            <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-white/[0.06] px-3 py-1.5 text-sm">
              <KeyRound className="size-4 text-gold" /> PIN <span className="font-mono text-lg font-bold tracking-[0.3em]">{pin}</span>
            </p>
          )}
          {deadline && (
            <p className="mt-2 text-xs text-white/55">
              {deadlineLabel ?? "Vence en"} <Countdown to={deadline} className="text-white" />
            </p>
          )}
          {children && <div className="mt-2 text-xs text-white/55">{children}</div>}
        </div>
      </div>
    </Panel>
  );
}
