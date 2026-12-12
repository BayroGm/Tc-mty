import type { NextRequest } from "next/server";
import { ADMIN_ROLES, authorizeApi } from "@/lib/session";
import { resolveDispute, type Resolution } from "@/lib/disputes";
import { handleApi, readJson } from "@/lib/api";
import { LedgerError } from "@/lib/ledger";

/**
 * Resolves a dispute atomically.
 * Body: { type: "RELEASE_SELLER" | "REFUND_BUYER" | "NO_ACTION" | "PARTIAL_REFUND", refundCents?: number, note: string }
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/admin/disputes/[id]/resolve">) {
  return handleApi(async () => {
    const admin = await authorizeApi(ADMIN_ROLES);
    const { id } = await ctx.params;
    const body = await readJson<{ type: string; refundCents: number; note: string }>(request);
    let resolution: Resolution;
    switch (body.type) {
      case "RELEASE_SELLER":
      case "REFUND_BUYER":
      case "NO_ACTION":
        resolution = { type: body.type };
        break;
      case "PARTIAL_REFUND":
        if (typeof body.refundCents !== "number") throw new LedgerError("Envía refundCents para el reembolso parcial.");
        resolution = { type: "PARTIAL_REFUND", refundCents: Math.round(body.refundCents) };
        break;
      default:
        throw new LedgerError("Tipo de resolución inválido.");
    }
    const result = await resolveDispute(admin, id, resolution, typeof body.note === "string" ? body.note : "");
    return { ok: true, ...result };
  });
}
