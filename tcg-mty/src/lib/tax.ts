import { feeFor } from "@/lib/config";

export const TAX_REGIMES: Record<string, string> = {
  "601": "General de Ley Personas Morales",
  "603": "Personas Morales con Fines no Lucrativos",
  "605": "Sueldos y Salarios",
  "606": "Arrendamiento",
  "612": "Personas Físicas con Actividades Empresariales y Profesionales",
  "616": "Sin obligaciones fiscales",
  "621": "Incorporación Fiscal",
  "625": "Actividades Empresariales a través de Plataformas Tecnológicas",
  "626": "Régimen Simplificado de Confianza (RESICO)",
};

const RFC_PATTERN = /^([A-ZÑ&]{3,4})(\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])([A-Z\d]{2})([A\d])$/;

export function normalizeRfc(raw: string) {
  return raw.trim().toUpperCase().replace(/[\s-]/g, "");
}

export function validateRfc(raw: string): { ok: true; rfc: string; kind: "FISICA" | "MORAL" } | { ok: false; message: string } {
  const rfc = normalizeRfc(raw);
  if (!RFC_PATTERN.test(rfc)) return { ok: false, message: "RFC inválido. Usa 13 caracteres (persona física) o 12 (persona moral)." };
  if (rfc === "XAXX010101000" || rfc === "XEXX010101000") return { ok: false, message: "El RFC genérico no es válido para retenciones." };
  return { ok: true, rfc, kind: rfc.length === 13 ? "FISICA" : "MORAL" };
}

export type WithholdingSettings = { isrWithholdingBps: number; isrWithholdingNoRfcBps: number; ivaWithholdingBps: number };

/**
 * Withholding applied to the seller when escrow is released (platform-intermediated sales).
 * Rates come from system settings so they can be adjusted to the seller's fiscal situation and current law.
 */
export function withholdingFor(grossCents: number, seller: { rfc: string | null }, settings: WithholdingSettings) {
  const isrBps = seller.rfc ? settings.isrWithholdingBps : settings.isrWithholdingNoRfcBps;
  const isr = feeFor(grossCents, isrBps);
  const iva = feeFor(grossCents, settings.ivaWithholdingBps);
  return { isrCents: isr, ivaCents: iva, totalCents: isr + iva, isrBps };
}
