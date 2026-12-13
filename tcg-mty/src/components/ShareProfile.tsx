"use client";

import { useState } from "react";
import { Check, Copy, QrCode as QrIcon, Share2 } from "lucide-react";
import { QrCode } from "@/components/QrCode";
import { btn } from "@/components/ui";

export function ShareProfile({ url, title, text }: { url: string; title: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(false);

  async function share() {
    if (navigator.share) {
      await navigator.share({ title, text, url }).catch(() => undefined);
      return;
    }
    await copy();
  }

  async function copy() {
    await navigator.clipboard.writeText(url).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <div className="flex flex-wrap gap-2">
        <a href={`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`} target="_blank" rel="noopener noreferrer" className={`${btn.primary} bg-emerald-400`}>
          <Share2 className="size-4" /> WhatsApp
        </a>
        <button type="button" onClick={share} className={btn.secondary}>
          {copied ? <Check className="size-4 text-emerald-300" /> : <Copy className="size-4" />} {copied ? "¡Copiado!" : "Compartir"}
        </button>
        <button type="button" onClick={() => setShowQr((v) => !v)} className={btn.secondary} aria-expanded={showQr}>
          <QrIcon className="size-4" /> QR
        </button>
      </div>
      {showQr && (
        <div className="rounded-2xl border border-line bg-white p-3">
          <QrCode value={url} size={180} />
          <p className="mt-1 text-center text-[10px] font-semibold text-ink">Escanéalo en la mesa</p>
        </div>
      )}
    </div>
  );
}
