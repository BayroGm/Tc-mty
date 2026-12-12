import { NextResponse, type NextRequest } from "next/server";
import { InvalidWebhookSignatureError, WebhookSignatureValidator } from "mercadopago";
import { db } from "@/lib/db";
import { processMercadoPagoPayment } from "@/lib/payments/process";

type MpNotification = { type?: string; topic?: string; action?: string; data?: { id?: string | number } };

export async function POST(request: NextRequest) {
  const secret = process.env.MP_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "Webhook no configurado." }, { status: 503 });

  const raw = await request.text();
  let body: MpNotification = {};
  try {
    body = raw ? (JSON.parse(raw) as MpNotification) : {};
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const params = request.nextUrl.searchParams;
  const topic = params.get("type") ?? params.get("topic") ?? body.type ?? body.topic ?? "unknown";
  const dataId = params.get("data.id") ?? params.get("id") ?? (body.data?.id !== undefined ? String(body.data.id) : null);
  const requestId = request.headers.get("x-request-id");

  try {
    WebhookSignatureValidator.validate({
      xSignature: request.headers.get("x-signature"),
      xRequestId: requestId,
      dataId,
      secret,
      toleranceSeconds: 600,
    });
  } catch (error) {
    const reason = error instanceof InvalidWebhookSignatureError ? error.reason : "unknown";
    console.warn(`[webhook] firma inválida (${reason}) request-id=${requestId ?? "-"}`);
    return NextResponse.json({ error: "Firma inválida." }, { status: 401 });
  }

  const event = await db.webhookEvent.create({
    data: { provider: "MERCADO_PAGO", requestId, topic, resourceId: dataId ?? "", payload: body as object },
  });

  if (topic !== "payment" || !dataId) {
    await db.webhookEvent.update({ where: { id: event.id }, data: { processedAt: new Date(), outcome: "ignored" } });
    return NextResponse.json({ ok: true, ignored: true });
  }

  try {
    const outcome = await processMercadoPagoPayment(dataId);
    await db.webhookEvent.update({ where: { id: event.id }, data: { processedAt: new Date(), outcome } });
    return NextResponse.json({ ok: true, outcome });
  } catch (error) {
    const message = error instanceof Error ? error.message : "error";
    await db.webhookEvent.update({ where: { id: event.id }, data: { outcome: `error: ${message}`.slice(0, 500) } });
    return NextResponse.json({ error: "Error procesando el pago; Mercado Pago reintentará." }, { status: 500 });
  }
}
