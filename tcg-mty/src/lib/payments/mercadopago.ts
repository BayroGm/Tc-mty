import "server-only";
import { MercadoPagoConfig, Payment as MpPayment, PaymentRefund, Preference } from "mercadopago";

export const MP_MIN_CHARGE_CENTS = 1000;

function client() {
  const accessToken = process.env.MP_ACCESS_TOKEN;
  if (!accessToken) throw new Error("MP_ACCESS_TOKEN no está configurado.");
  return new MercadoPagoConfig({ accessToken, options: { timeout: 10000 } });
}

export function paymentsEnabled() {
  return Boolean(process.env.MP_ACCESS_TOKEN && process.env.MP_WEBHOOK_SECRET);
}

function appUrl() {
  const url = process.env.APP_URL ?? process.env.AUTH_URL;
  if (!url) throw new Error("APP_URL no está configurada.");
  return url.replace(/\/$/, "");
}

export async function createPreference(input: {
  paymentId: string;
  title: string;
  amountCents: number;
  payerEmail: string | null;
  expiresAt: Date;
}) {
  const base = appUrl();
  const returnUrl = `${base}/pagos/${input.paymentId}`;
  const https = base.startsWith("https://");
  const preference = await new Preference(client()).create({
    body: {
      items: [{ id: input.paymentId, title: input.title, quantity: 1, unit_price: input.amountCents / 100, currency_id: "MXN" }],
      external_reference: input.paymentId,
      metadata: { tcgmty_payment_id: input.paymentId },
      notification_url: `${base}/api/webhooks/payments?source_news=webhooks`,
      back_urls: { success: returnUrl, pending: returnUrl, failure: returnUrl },
      ...(https ? { auto_return: "approved" } : {}),
      expires: true,
      expiration_date_from: new Date().toISOString(),
      expiration_date_to: input.expiresAt.toISOString(),
      date_of_expiration: input.expiresAt.toISOString(),
      statement_descriptor: "TCGMTY",
      binary_mode: false,
      ...(input.payerEmail ? { payer: { email: input.payerEmail } } : {}),
    },
    requestOptions: { idempotencyKey: `pref-${input.paymentId}` },
  });
  const sandbox = process.env.MP_USE_SANDBOX === "true";
  const initPoint = sandbox ? (preference.sandbox_init_point ?? preference.init_point) : preference.init_point;
  if (!preference.id || !initPoint) throw new Error("Mercado Pago no devolvió la preferencia de pago.");
  return { preferenceId: preference.id, initPoint };
}

export async function fetchPayment(externalPaymentId: string) {
  return new MpPayment(client()).get({ id: externalPaymentId });
}

export async function refundPayment(externalPaymentId: string, reason: string) {
  return new PaymentRefund(client()).create({
    payment_id: externalPaymentId,
    requestOptions: { idempotencyKey: `refund-${externalPaymentId}-${reason}`.slice(0, 64) },
  });
}
