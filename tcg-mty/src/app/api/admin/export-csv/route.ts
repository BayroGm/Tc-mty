import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ADMIN_ROLES, AuthorizationError, authorizeApi } from "@/lib/session";
import { toCsv } from "@/lib/csv";

const pesos = (cents: number) => (cents / 100).toFixed(2);

function parseDate(raw: string | null, endOfDay: boolean) {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const d = new Date(`${raw}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}-06:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Financial report of completed orders: GET /api/admin/export-csv?from=YYYY-MM-DD&to=YYYY-MM-DD
 * (defaults to the current month in America/Monterrey). Includes fees, tax withholding, refunds and net payout.
 */
export async function GET(request: NextRequest) {
  try {
    await authorizeApi(ADMIN_ROLES);
  } catch (error) {
    if (error instanceof AuthorizationError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
  const params = request.nextUrl.searchParams;
  const now = new Date();
  const monthStart = new Date(`${now.toISOString().slice(0, 7)}-01T00:00:00.000-06:00`);
  const from = parseDate(params.get("from"), false) ?? monthStart;
  const to = parseDate(params.get("to"), true) ?? now;
  if (from > to) return NextResponse.json({ error: "El rango de fechas es inválido." }, { status: 400 });

  const orders = await db.order.findMany({
    where: { status: "COMPLETED", completedAt: { gte: from, lte: to } },
    include: { buyer: true, seller: true, store: true, listing: { include: { catalog: true } } },
    orderBy: { completedAt: "asc" },
    take: 50000,
  });

  const fmt = new Intl.DateTimeFormat("es-MX", { dateStyle: "short", timeStyle: "short", timeZone: "America/Monterrey" });
  const header = [
    "fecha_liberacion",
    "pedido",
    "canal",
    "motivo_liberacion",
    "tienda",
    "vendedor",
    "vendedor_email",
    "vendedor_rfc",
    "vendedor_regimen",
    "comprador",
    "juego",
    "carta",
    "edicion",
    "cantidad",
    "monto_bruto_mxn",
    "reembolso_mxn",
    "base_vendedor_mxn",
    "comision_pct",
    "comision_mxn",
    "retencion_fiscal_mxn",
    "neto_vendedor_mxn",
  ];
  let gross = 0;
  let fees = 0;
  let taxes = 0;
  let refunds = 0;
  let net = 0;
  const rows = orders.map((o) => {
    const base = o.amountCents - o.refundedCents;
    const payout = base - o.feeCents - o.taxWithheldCents;
    gross += o.amountCents;
    fees += o.feeCents;
    taxes += o.taxWithheldCents;
    refunds += o.refundedCents;
    net += payout;
    return [
      o.completedAt ? fmt.format(o.completedAt) : "",
      o.code,
      o.channel === "IN_PERSON" ? "Mesa (QR)" : "En línea",
      o.releaseReason ?? (o.refundedCents ? "DISPUTA" : ""),
      o.store?.name ?? "",
      o.seller.name ?? o.seller.handle ?? "",
      o.seller.email ?? "",
      o.seller.rfc ?? "",
      o.seller.taxRegime ?? "",
      o.buyer.name ?? o.buyer.handle ?? "",
      o.listing.catalog.game,
      o.listing.catalog.name,
      o.listing.catalog.setCode,
      o.quantity,
      pesos(o.amountCents),
      pesos(o.refundedCents),
      pesos(base),
      (o.feeRateBps / 100).toFixed(2),
      pesos(o.feeCents),
      pesos(o.taxWithheldCents),
      pesos(payout),
    ];
  });
  rows.push([]);
  rows.push(["TOTALES", `${orders.length} pedidos`, "", "", "", "", "", "", "", "", "", "", "", "", pesos(gross), pesos(refunds), pesos(gross - refunds), "", pesos(fees), pesos(taxes), pesos(net)]);

  const day = (d: Date) => d.toISOString().slice(0, 10);
  return new NextResponse(`﻿${toCsv([header, ...rows])}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="tcgmty-contable-${day(from)}_${day(to)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
