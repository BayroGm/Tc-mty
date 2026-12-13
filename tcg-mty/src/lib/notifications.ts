import "server-only";
import { after } from "next/server";
import { db } from "@/lib/db";

export type NotificationEvent =
  | "ORDER_PAID"
  | "ORDER_DEPOSITED"
  | "ORDER_COMPLETED"
  | "ORDER_EXPIRED"
  | "ORDER_CANCELLED"
  | "ESCROW_AUTO_RELEASED"
  | "QR_CHECKOUT_PAID"
  | "QR_CHECKOUT_EXPIRED"
  | "PAYOUT_REQUESTED"
  | "PAYOUT_PAID"
  | "PAYOUT_REJECTED"
  | "PAYMENT_APPROVED"
  | "PAYMENT_REFUNDED"
  | "OFFER_RECEIVED"
  | "OFFER_COUNTERED"
  | "OFFER_ACCEPTED"
  | "OFFER_REJECTED"
  | "OFFER_WITHDRAWN"
  | "OFFER_EXPIRED"
  | "QR_CHECKOUT_CANCELLED"
  | "DISPUTE_OPENED"
  | "DISPUTE_RESOLVED"
  | "STORE_ORDER_READY"
  | "AUCTION_OUTBID"
  | "AUCTION_WON"
  | "AUCTION_SOLD"
  | "AUCTION_NO_BIDS"
  | "AUCTION_CANCELLED"
  | "AUCTION_PAYMENT_EXPIRED"
  | "LOOT_CLAIMED"
  | "LOOT_PAID"
  | "LOOT_CLAIM_EXPIRED"
  | "LOOT_PICKUP_EXPIRED"
  | "BOUNTY_CLAIMED"
  | "BOUNTY_READY"
  | "BOUNTY_COMPLETED"
  | "BOUNTY_CLAIM_LAPSED"
  | "BOUNTY_EXPIRED"
  | "BOUNTY_AUTO_RELEASED"
  | "BOUNTY_DEPOSIT_REJECTED"
  | "TRADE_PROPOSED"
  | "TRADE_COUNTERED"
  | "TRADE_ACCEPTED"
  | "TRADE_REJECTED"
  | "TRADE_CANCELLED"
  | "TRADE_EXPIRED"
  | "TRADE_DEPOSITED"
  | "TRADE_DEPOSIT_REJECTED"
  | "TRADE_READY"
  | "TRADE_COMPLETED"
  | "TRADE_FAILED"
  | "PRICE_WATCH_HIT";

export type NotificationInput = {
  userId: string;
  event: NotificationEvent;
  title: string;
  body: string;
  href?: string;
  data?: Record<string, string | number | boolean | null>;
};

type Recipient = { id: string; name: string | null; phone: string | null; notifyWhatsApp: boolean };

export type OutgoingNotification = NotificationInput & { id: string; recipient: Recipient };

export type DeliveryResult = { status: "sent" | "skipped" | "failed"; detail?: string };

export interface NotificationChannel {
  readonly name: string;
  deliver(notification: OutgoingNotification): Promise<DeliveryResult>;
}

class ConsoleChannel implements NotificationChannel {
  readonly name = "console";
  async deliver(n: OutgoingNotification): Promise<DeliveryResult> {
    if (process.env.NODE_ENV === "production") return { status: "skipped", detail: "solo desarrollo" };
    console.info(`[notify] ${n.event} → ${n.recipient.name ?? n.recipient.id}: ${n.title} · ${n.body}`);
    return { status: "sent" };
  }
}

class WhatsAppCloudChannel implements NotificationChannel {
  readonly name = "whatsapp";
  constructor(
    private token = process.env.WHATSAPP_TOKEN,
    private phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID,
    private apiVersion = process.env.WHATSAPP_API_VERSION ?? "v21.0",
  ) {}

  async deliver(n: OutgoingNotification): Promise<DeliveryResult> {
    if (!this.token || !this.phoneNumberId) return { status: "skipped", detail: "WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID no configurados" };
    if (!n.recipient.phone || !n.recipient.notifyWhatsApp) return { status: "skipped", detail: "usuario sin WhatsApp habilitado" };
    const appUrl = process.env.APP_URL ?? "";
    const res = await fetch(`https://graph.facebook.com/${this.apiVersion}/${this.phoneNumberId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: n.recipient.phone.replace(/\D/g, ""),
        type: "text",
        text: { preview_url: Boolean(appUrl && n.href), body: `*${n.title}*\n${n.body}${appUrl && n.href ? `\n${appUrl}${n.href}` : ""}` },
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { status: "failed", detail: `HTTP ${res.status}` };
    return { status: "sent" };
  }
}

class PushWebhookChannel implements NotificationChannel {
  readonly name = "push";
  constructor(
    private url = process.env.PUSH_WEBHOOK_URL,
    private secret = process.env.PUSH_WEBHOOK_SECRET,
  ) {}

  async deliver(n: OutgoingNotification): Promise<DeliveryResult> {
    if (!this.url) return { status: "skipped", detail: "PUSH_WEBHOOK_URL no configurado" };
    const res = await fetch(this.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(this.secret ? { Authorization: `Bearer ${this.secret}` } : {}) },
      body: JSON.stringify({ externalUserId: n.recipient.id, event: n.event, title: n.title, body: n.body, url: n.href, data: n.data ?? {} }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { status: "failed", detail: `HTTP ${res.status}` };
    return { status: "sent" };
  }
}

export class NotificationService {
  constructor(private readonly channels: NotificationChannel[]) {}

  /** Persists the in-app notification (the source of truth) and returns the rows to fan out. */
  async record(inputs: NotificationInput[]) {
    const rows: OutgoingNotification[] = [];
    for (const input of inputs) {
      const created = await db.notification.create({
        data: {
          userId: input.userId,
          event: input.event,
          title: input.title,
          body: input.body,
          href: input.href,
          data: input.data ?? undefined,
          deliveries: { inApp: { status: "sent" } },
        },
        include: { user: { select: { id: true, name: true, phone: true, notifyWhatsApp: true } } },
      });
      rows.push({ ...input, id: created.id, recipient: created.user });
    }
    return rows;
  }

  /** Delivers to external channels (WhatsApp, Push, console) and stores each channel's result. */
  async dispatch(rows: OutgoingNotification[]) {
    for (const row of rows) {
      const deliveries: Record<string, DeliveryResult> = { inApp: { status: "sent" } };
      for (const channel of this.channels) {
        try {
          deliveries[channel.name] = await channel.deliver(row);
        } catch (error) {
          deliveries[channel.name] = { status: "failed", detail: error instanceof Error ? error.message : "error" };
        }
      }
      await db.notification.update({ where: { id: row.id }, data: { deliveries } });
    }
  }

  /** Records now, delivers externally after the response is sent. */
  async notify(inputs: NotificationInput[]) {
    if (inputs.length === 0) return;
    const rows = await this.record(inputs);
    after(() => this.dispatch(rows));
  }

  /** Records and delivers synchronously (cron jobs, scripts). */
  async notifyNow(inputs: NotificationInput[]) {
    if (inputs.length === 0) return;
    await this.dispatch(await this.record(inputs));
  }
}

export const notifications = new NotificationService([new ConsoleChannel(), new WhatsAppCloudChannel(), new PushWebhookChannel()]);
