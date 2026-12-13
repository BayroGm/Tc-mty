import "server-only";
import { db } from "@/lib/db";
import { formatMXN } from "@/lib/config";

/**
 * WhatsApp Business Cloud API (Meta Graph) dispatcher.
 *
 * Every outbound message is an approved template (business-initiated conversations outside the
 * 24 h window require one). Register these templates in Meta Business Manager, language es_MX:
 *
 *  tcgmty_deposito_pendiente  (UTILITY)  Body: {{1}} carta · {{2}} monto · {{3}} tienda · {{4}} fecha límite
 *                                        Button URL: {APP_URL}/{{1}}
 *  tcgmty_listo_para_recoger  (UTILITY)  Body: {{1}} carta/lote · {{2}} tienda · {{3}} PIN · {{4}} código de retiro
 *                                        Button URL: {APP_URL}/{{1}}
 *  tcgmty_propuesta_recibida  (UTILITY)  Body: {{1}} tipo de propuesta · {{2}} detalle
 *                                        Button URL: {APP_URL}/{{1}}
 *  tcgmty_alerta_precio       (UTILITY)  Body: {{1}} carta · {{2}} precio · {{3}} condición y edición
 *                                        Button URL: {APP_URL}/{{1}}
 *  tcgmty_codigo_verificacion (AUTHENTICATION, copy-code button)  Body: {{1}} código
 */
export const WHATSAPP_TEMPLATES = {
  DEPOSIT_REMINDER: "tcgmty_deposito_pendiente",
  READY_FOR_PICKUP: "tcgmty_listo_para_recoger",
  PROPOSAL_RECEIVED: "tcgmty_propuesta_recibida",
  PRICE_ALERT: "tcgmty_alerta_precio",
  VERIFICATION_CODE: "tcgmty_codigo_verificacion",
} as const;

export type WhatsAppTemplate = (typeof WHATSAPP_TEMPLATES)[keyof typeof WHATSAPP_TEMPLATES];

export type WhatsAppResult = { status: "sent" | "skipped" | "failed"; detail?: string; messageId?: string };

export type WhatsAppMessage = {
  template: WhatsAppTemplate;
  params: string[];
  /** Dynamic suffix for a URL button (path without the leading slash). */
  urlSuffix?: string;
  /** Authentication templates: value for the copy-code button. */
  copyCode?: string;
};

type Recipient = { id: string; phone: string | null; phoneVerifiedAt: Date | null; notifyWhatsApp: boolean };

type NotificationLike = {
  event: string;
  title: string;
  body: string;
  href?: string;
  data?: Record<string, string | number | boolean | null>;
  recipient: Recipient;
};

function config() {
  return {
    token: process.env.WHATSAPP_TOKEN?.trim() || null,
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || null,
    apiVersion: process.env.WHATSAPP_API_VERSION?.trim() || "v21.0",
    language: process.env.WHATSAPP_TEMPLATE_LANG?.trim() || "es_MX",
  };
}

export function whatsappConfigured() {
  const c = config();
  return Boolean(c.token && c.phoneNumberId);
}

/** Normalizes Mexican mobile numbers to E.164 (+52 + 10 digits). Accepts 10 digits, 52…, +52… and the legacy 521… prefix. */
export function normalizeMxPhone(input: string) {
  let digits = input.replace(/\D/g, "");
  if (digits.length === 13 && digits.startsWith("521")) digits = `52${digits.slice(3)}`;
  if (digits.length === 12 && digits.startsWith("52")) digits = digits.slice(2);
  if (digits.length !== 10 || /^0|^1/.test(digits)) return null;
  return `+52${digits}`;
}

export function maskPhone(phone: string) {
  const d = phone.replace(/\D/g, "").slice(-10);
  return `+52 ${d.slice(0, 2)} •••• ${d.slice(-4)}`;
}

/** Template parameters cannot contain newlines, tabs or more than four consecutive spaces. */
function param(value: string | number, max = 240) {
  const text = String(value).replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text || "—";
}

const monterrey = new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Monterrey" });

/** Sends one template message. Never throws: failures come back as a DeliveryResult. */
export async function sendWhatsAppTemplate(toE164: string, message: WhatsAppMessage): Promise<WhatsAppResult> {
  const c = config();
  if (!c.token || !c.phoneNumberId) return { status: "skipped", detail: "WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID no configurados" };
  const components: Record<string, unknown>[] = [{ type: "body", parameters: message.params.map((p) => ({ type: "text", text: param(p) })) }];
  if (message.copyCode) components.push({ type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: message.copyCode }] });
  else if (message.urlSuffix) components.push({ type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: message.urlSuffix.replace(/^\/+/, "") }] });

  try {
    const res = await fetch(`https://graph.facebook.com/${c.apiVersion}/${c.phoneNumberId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${c.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: toE164.replace(/\D/g, ""),
        type: "template",
        template: { name: message.template, language: { code: c.language }, components },
      }),
      signal: AbortSignal.timeout(8000),
    });
    const payload = (await res.json().catch(() => null)) as { messages?: { id: string }[]; error?: { message?: string; code?: number } } | null;
    if (!res.ok) return { status: "failed", detail: `HTTP ${res.status}${payload?.error ? ` · ${payload.error.code ?? ""} ${payload.error.message ?? ""}`.trimEnd() : ""}` };
    return { status: "sent", messageId: payload?.messages?.[0]?.id };
  } catch (error) {
    return { status: "failed", detail: error instanceof Error ? error.message : "error de red" };
  }
}

/** Sends the one-time verification code. In local development without keys the code is logged instead. */
export async function sendVerificationCode(toE164: string, code: string): Promise<WhatsAppResult & { devLogged?: boolean }> {
  if (!whatsappConfigured()) {
    if (process.env.NODE_ENV !== "production") {
      console.info(`[whatsapp:dev] Código de verificación para ${maskPhone(toE164)}: ${code}`);
      return { status: "skipped", detail: "modo desarrollo", devLogged: true };
    }
    return { status: "skipped", detail: "WhatsApp no configurado" };
  }
  return sendWhatsAppTemplate(toE164, { template: WHATSAPP_TEMPLATES.VERIFICATION_CODE, params: [code], copyCode: code });
}

const PROPOSAL_LABELS: Record<string, string> = {
  OFFER_RECEIVED: "Nueva oferta por tus cartas",
  OFFER_COUNTERED: "Contraoferta recibida",
  TRADE_PROPOSED: "Nueva propuesta de intercambio",
  TRADE_COUNTERED: "Contraoferta de intercambio",
};

/**
 * Maps an in-app notification to a template for the critical events. Returns null for everything
 * else (those stay in-app / push only). PINs and pickup codes are read from the database here so
 * they never have to live inside the notification payload.
 */
export async function buildWhatsAppMessage(n: NotificationLike): Promise<WhatsAppMessage | null> {
  const data = n.data ?? {};
  const href = n.href ?? "";
  switch (n.event) {
    case "ORDER_PAID": {
      if (typeof data.orderCode !== "string") return null;
      const order = await db.order.findUnique({ where: { code: data.orderCode }, include: { listing: { include: { catalog: true } }, store: true } });
      if (!order || order.sellerId !== n.recipient.id || order.status !== "ESCROW_HELD" || !order.depositDueAt) return null;
      return {
        template: WHATSAPP_TEMPLATES.DEPOSIT_REMINDER,
        params: [`${order.quantity}× ${order.listing.catalog.name}`, formatMXN(order.amountCents), order.store?.name ?? "tu tienda", monterrey.format(order.depositDueAt)],
        urlSuffix: href,
      };
    }
    case "ORDER_DEPOSITED": {
      if (typeof data.orderCode !== "string") return null;
      const order = await db.order.findUnique({ where: { code: data.orderCode }, include: { listing: { include: { catalog: true } }, store: true } });
      if (!order || order.buyerId !== n.recipient.id || !order.pickupPin || !order.pickupCode) return null;
      return {
        template: WHATSAPP_TEMPLATES.READY_FOR_PICKUP,
        params: [`${order.quantity}× ${order.listing.catalog.name}`, order.store?.name ?? "la tienda", order.pickupPin, order.pickupCode],
        urlSuffix: href,
      };
    }
    case "BOUNTY_READY": {
      if (typeof data.bountyCode !== "string") return null;
      const bounty = await db.bounty.findUnique({ where: { code: data.bountyCode }, include: { catalog: true, store: true } });
      if (!bounty || bounty.requesterId !== n.recipient.id || !bounty.pickupPin || !bounty.pickupCode) return null;
      return { template: WHATSAPP_TEMPLATES.READY_FOR_PICKUP, params: [bounty.catalog.name, bounty.store.name, bounty.pickupPin, bounty.pickupCode], urlSuffix: href };
    }
    case "TRADE_READY": {
      if (typeof data.tradeCode !== "string") return null;
      const trade = await db.trade.findUnique({ where: { code: data.tradeCode }, include: { store: true, items: true } });
      if (!trade) return null;
      const isInitiator = trade.initiatorId === n.recipient.id;
      if (!isInitiator && trade.counterpartyId !== n.recipient.id) return null;
      const pin = isInitiator ? trade.initiatorPickupPin : trade.counterpartyPickupPin;
      const code = isInitiator ? trade.initiatorPickupCode : trade.counterpartyPickupCode;
      if (!pin || !code) return null;
      const receiving = trade.items.filter((i) => i.side === (isInitiator ? "COUNTERPARTY" : "INITIATOR")).reduce((s, i) => s + i.quantity, 0);
      return { template: WHATSAPP_TEMPLATES.READY_FOR_PICKUP, params: [`Intercambio ${trade.code} (${receiving} carta${receiving === 1 ? "" : "s"})`, trade.store.name, pin, code], urlSuffix: href };
    }
    case "OFFER_RECEIVED":
    case "OFFER_COUNTERED":
    case "TRADE_PROPOSED":
    case "TRADE_COUNTERED":
      return { template: WHATSAPP_TEMPLATES.PROPOSAL_RECEIVED, params: [PROPOSAL_LABELS[n.event], n.body], urlSuffix: href };
    case "PRICE_WATCH_HIT": {
      if (typeof data.listingId !== "string") return null;
      const listing = await db.listing.findUnique({ where: { id: data.listingId }, include: { catalog: true } });
      if (!listing) return null;
      return {
        template: WHATSAPP_TEMPLATES.PRICE_ALERT,
        params: [listing.catalog.name, formatMXN(listing.priceCents), `${listing.condition} · ${listing.catalog.setCode} · ${listing.language}`],
        urlSuffix: href,
      };
    }
    default:
      return null;
  }
}

/** Channel entry point used by NotificationService. */
export async function deliverWhatsApp(n: NotificationLike): Promise<WhatsAppResult> {
  if (!n.recipient.notifyWhatsApp || !n.recipient.phone) return { status: "skipped", detail: "usuario sin WhatsApp activado" };
  if (!n.recipient.phoneVerifiedAt) return { status: "skipped", detail: "teléfono sin verificar" };
  const message = await buildWhatsAppMessage(n);
  if (!message) return { status: "skipped", detail: "evento no crítico" };
  if (!whatsappConfigured()) return { status: "skipped", detail: "WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID no configurados" };
  return sendWhatsAppTemplate(n.recipient.phone, message);
}
