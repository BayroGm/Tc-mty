"use client";

import { QRCodeSVG } from "qrcode.react";

export function QrCode({ value, size = 200, muted = false }: { value: string; size?: number; muted?: boolean }) {
  return (
    <div className={`inline-block rounded-2xl bg-white p-3 ${muted ? "opacity-30 blur-[2px]" : ""}`}>
      <QRCodeSVG value={value} size={size} level="M" bgColor="#ffffff" fgColor="#07080d" />
    </div>
  );
}
