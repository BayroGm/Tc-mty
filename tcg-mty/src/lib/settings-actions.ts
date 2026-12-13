"use server";

import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { refresh } from "next/cache";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { maskPhone, normalizeMxPhone, sendVerificationCode, whatsappConfigured } from "@/lib/notifications/whatsapp";
import { RESERVED_HANDLES, normalizeHandle } from "@/lib/public-profile";

export type SettingsResult = { ok: boolean; message: string; devCode?: string };

const CODE_TTL_MS = 10 * 60_000;
const RESEND_COOLDOWN_MS = 60_000;
const MAX_CODES_PER_HOUR = 5;
const MAX_ATTEMPTS = 5;

function hashCode(userId: string, phone: string, code: string) {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET no está configurado.");
  return createHmac("sha256", secret).update(`${userId}:${phone}:${code}`).digest("hex");
}

/** Sends a 6-digit code over WhatsApp to prove the user owns the +52 number. */
export async function requestPhoneCode(phoneInput: string): Promise<SettingsResult> {
  const user = await getCurrentUser();
  const phone = normalizeMxPhone(phoneInput);
  if (!phone) return { ok: false, message: "Escribe un celular mexicano de 10 dígitos (ej. 81 1234 5678)." };
  if (user.phone === phone && user.phoneVerifiedAt) return { ok: false, message: "Ese número ya está verificado en tu cuenta." };

  const owner = await db.user.findFirst({ where: { phone, phoneVerifiedAt: { not: null }, id: { not: user.id } }, select: { id: true } });
  if (owner) return { ok: false, message: "Ese número ya está vinculado a otra cuenta de TCG MTY." };

  const since = new Date(Date.now() - 3600_000);
  const recent = await db.phoneVerification.findMany({ where: { userId: user.id, createdAt: { gte: since } }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  if (recent.length >= MAX_CODES_PER_HOUR) return { ok: false, message: "Pediste demasiados códigos. Intenta de nuevo en una hora." };
  if (recent[0] && Date.now() - recent[0].createdAt.getTime() < RESEND_COOLDOWN_MS) {
    const wait = Math.ceil((RESEND_COOLDOWN_MS - (Date.now() - recent[0].createdAt.getTime())) / 1000);
    return { ok: false, message: `Espera ${wait} s para pedir otro código.` };
  }
  if (!whatsappConfigured() && process.env.NODE_ENV === "production") {
    return { ok: false, message: "La verificación por WhatsApp aún no está disponible. Inténtalo más tarde." };
  }

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await db.$transaction([
    db.phoneVerification.updateMany({ where: { userId: user.id, consumedAt: null }, data: { consumedAt: new Date() } }),
    db.phoneVerification.create({ data: { userId: user.id, phone, codeHash: hashCode(user.id, phone, code), expiresAt: new Date(Date.now() + CODE_TTL_MS) } }),
  ]);
  const sent = await sendVerificationCode(phone, code);
  if (sent.status === "failed") return { ok: false, message: "WhatsApp no pudo entregar el código. Revisa el número e inténtalo de nuevo." };
  if (sent.devLogged) {
    return { ok: true, message: `Modo desarrollo: WhatsApp no está configurado; el código se imprimió en la consola del servidor.`, devCode: code };
  }
  return { ok: true, message: `Enviamos un código de 6 dígitos por WhatsApp a ${maskPhone(phone)}. Vence en 10 minutos.` };
}

/** Verifies the code; on success the number becomes the account's WhatsApp and notifications turn on. */
export async function confirmPhoneCode(codeInput: string): Promise<SettingsResult> {
  const user = await getCurrentUser();
  const code = codeInput.replace(/\D/g, "");
  if (code.length !== 6) return { ok: false, message: "El código tiene 6 dígitos." };
  const pending = await db.phoneVerification.findFirst({ where: { userId: user.id, consumedAt: null }, orderBy: { createdAt: "desc" } });
  if (!pending || pending.expiresAt <= new Date()) return { ok: false, message: "El código venció. Pide uno nuevo." };
  if (pending.attempts >= MAX_ATTEMPTS) return { ok: false, message: "Demasiados intentos. Pide un código nuevo." };

  const expected = Buffer.from(pending.codeHash, "hex");
  const actual = Buffer.from(hashCode(user.id, pending.phone, code), "hex");
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    await db.phoneVerification.update({ where: { id: pending.id }, data: { attempts: { increment: 1 } } });
    const left = MAX_ATTEMPTS - pending.attempts - 1;
    return { ok: false, message: left > 0 ? `Código incorrecto. Te quedan ${left} intento${left === 1 ? "" : "s"}.` : "Código incorrecto. Pide uno nuevo." };
  }

  const taken = await db.user.findFirst({ where: { phone: pending.phone, phoneVerifiedAt: { not: null }, id: { not: user.id } }, select: { id: true } });
  if (taken) return { ok: false, message: "Ese número se vinculó a otra cuenta mientras tanto." };

  const consumed = await db.phoneVerification.updateMany({ where: { id: pending.id, consumedAt: null }, data: { consumedAt: new Date() } });
  if (consumed.count !== 1) return { ok: false, message: "Este código ya se usó." };
  await db.user.update({ where: { id: user.id }, data: { phone: pending.phone, phoneVerifiedAt: new Date(), notifyWhatsApp: true } });
  refresh();
  return { ok: true, message: `¡Listo! ${maskPhone(pending.phone)} quedó verificado y los avisos por WhatsApp están activos.` };
}

export async function setWhatsAppNotifications(enabled: boolean): Promise<SettingsResult> {
  const user = await getCurrentUser();
  if (enabled && (!user.phone || !user.phoneVerifiedAt)) return { ok: false, message: "Primero verifica tu número de WhatsApp." };
  await db.user.update({ where: { id: user.id }, data: { notifyWhatsApp: enabled } });
  refresh();
  return { ok: true, message: enabled ? "Avisos por WhatsApp activados." : "Avisos por WhatsApp en pausa. Seguirás viéndolos en la app." };
}

export async function unlinkPhone(): Promise<SettingsResult> {
  const user = await getCurrentUser();
  await db.$transaction([
    db.user.update({ where: { id: user.id }, data: { phone: null, phoneVerifiedAt: null, notifyWhatsApp: false } }),
    db.phoneVerification.updateMany({ where: { userId: user.id, consumedAt: null }, data: { consumedAt: new Date() } }),
  ]);
  refresh();
  return { ok: true, message: "Número desvinculado." };
}

/** Public folder identity: @handle (URL /@handle) and a short tagline. */
export async function updatePublicProfile(input: { handle: string; tagline: string }): Promise<SettingsResult> {
  const user = await getCurrentUser();
  const handle = normalizeHandle(input.handle);
  if (!handle) return { ok: false, message: "Usa de 3 a 32 caracteres: minúsculas, números, guion o guion bajo (sin empezar ni terminar con ellos)." };
  if (RESERVED_HANDLES.has(handle)) return { ok: false, message: "Ese usuario está reservado. Elige otro." };
  const tagline = input.tagline.replace(/\s+/g, " ").trim().slice(0, 140);
  if (handle !== user.handle) {
    const taken = await db.user.findUnique({ where: { handle }, select: { id: true } });
    if (taken) return { ok: false, message: `@${handle} ya está ocupado.` };
  }
  try {
    await db.user.update({ where: { id: user.id }, data: { handle, tagline } });
  } catch {
    return { ok: false, message: `@${handle} ya está ocupado.` };
  }
  refresh();
  return { ok: true, message: `Tu carpeta pública está en /@${handle}.` };
}
