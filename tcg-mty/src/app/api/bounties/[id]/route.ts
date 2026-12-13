import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getOptionalUser, authorizeApi } from "@/lib/session";
import { cancelBounty } from "@/lib/bounties";
import { handleApi } from "@/lib/api";
import { DomainError } from "@/lib/ledger";

/** Bounty detail. Deposit/pickup codes are only returned to the hunter / requester respectively. */
export async function GET(_request: NextRequest, ctx: RouteContext<"/api/bounties/[id]">) {
  return handleApi(async () => {
    const { id } = await ctx.params;
    const [user, b] = await Promise.all([getOptionalUser(), db.bounty.findUnique({ where: { id }, include: { catalog: true, store: true } })]);
    if (!b) throw new DomainError("Bounty no encontrado.", 404);
    const storeAccountId = user?.storeId ? (await db.store.findUnique({ where: { id: user.storeId } }))?.accountUserId : null;
    const isRequester = user?.id === b.requesterId;
    const isHunter = Boolean(b.hunterId && (b.hunterId === user?.id || b.hunterId === storeAccountId));
    if (b.status !== "OPEN" && !isRequester && !isHunter && user?.role !== "SUPER_ADMIN") throw new DomainError("Bounty no encontrado.", 404);
    return {
      bounty: {
        id: b.id,
        code: b.code,
        status: b.status,
        card: { name: b.catalog.name, game: b.catalog.game, setCode: b.catalog.setCode, imageUrl: b.catalog.imageUrl },
        minCondition: b.minCondition,
        language: b.language,
        finish: b.finish,
        rewardCents: b.rewardCents,
        store: { name: b.store.name, address: b.store.address, hours: b.store.hours },
        expiresAt: b.expiresAt.toISOString(),
        role: isRequester ? "REQUESTER" : isHunter ? "HUNTER" : "VIEWER",
        depositCode: isHunter ? b.depositCode : null,
        depositDueAt: isHunter || isRequester ? (b.depositDueAt?.toISOString() ?? null) : null,
        pickupCode: isRequester ? b.pickupCode : null,
        pickupPin: isRequester ? b.pickupPin : null,
        pickupDueAt: isRequester ? (b.pickupDueAt?.toISOString() ?? null) : null,
      },
    };
  });
}

/** Cancels an OPEN bounty and refunds the full reward (BOUNTY_REFUND). */
export async function DELETE(_request: NextRequest, ctx: RouteContext<"/api/bounties/[id]">) {
  return handleApi(async () => {
    const user = await authorizeApi();
    const { id } = await ctx.params;
    return cancelBounty(user, id);
  });
}
