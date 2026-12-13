import "server-only";
import type { Condition, Finish, Game, Language, Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { DomainError, LedgerError, postLedgerEntryForUser } from "@/lib/ledger";
import { bountyCode, bountyDepositCode, bountyPickupCode, randomPin } from "@/lib/codes";
import { CONDITIONS, CONDITION_LABEL, FINISHES, LANGUAGES, LANGUAGE_LABEL, feeFor, formatMXN, meetsCondition } from "@/lib/config";
import { resolveCatalogPrinting } from "@/lib/catalog-resolve";
import { ensureStoreAccount } from "@/lib/stores";
import { getSettings, type Settings } from "@/lib/settings";
import { withholdingFor } from "@/lib/tax";
import { notifications, type NotificationInput } from "@/lib/notifications";
import {
  BOUNTY_ABANDON_PENALTY,
  BOUNTY_NO_SHOW_PENALTY,
  MIN_REPUTATION_TO_CLAIM,
  lowerReputation,
  penalizeNoShow,
  rewardReputation,
} from "@/lib/reputation";
import type { CurrentUser } from "@/lib/session";
import { grantXp, type AwardXpInput } from "@/lib/xp";

type Tx = Prisma.TransactionClient;

const HOUR = 3600_000;
export const BOUNTY_CLAIM_WINDOW_HOURS = 48;
export const BOUNTY_VALIDITY_DAYS = [7, 14, 30] as const;
export const BOUNTY_MIN_REWARD_CENTS = 2_000;
export const BOUNTY_MAX_REWARD_CENTS = 10_000_000;
export const BOUNTY_MAX_OPEN_PER_USER = 25;
export const BOUNTY_MAX_ACTIVE_CLAIMS = 5;

export type CreateBountyInput = {
  game: string;
  externalId: string;
  name: string;
  minCondition: string;
  language: string | null;
  finish: string | null;
  rewardCents: number;
  storeId: string;
  validityDays: number;
  note?: string | null;
};

function requirementText(b: { minCondition: string; language: string | null; finish: string | null }) {
  const parts = [`${b.minCondition} o mejor`];
  if (b.language) parts.push(LANGUAGE_LABEL[b.language] ?? b.language);
  if (b.finish) parts.push(b.finish === "FOIL" ? "Foil" : "Normal");
  return parts.join(" · ");
}

function assertActiveUser(user: { suspendedAt: Date | null }) {
  if (user.suspendedAt) throw new DomainError("Tu cuenta está suspendida.", 422);
}

/* ------------------------------ Create / cancel ------------------------------ */

export async function createBounty(user: CurrentUser, input: CreateBountyInput) {
  assertActiveUser(user);
  if (!CONDITIONS.includes(input.minCondition as Condition)) throw new LedgerError("Condición mínima inválida.");
  if (input.language !== null && !LANGUAGES.includes(input.language as Language)) throw new LedgerError("Idioma inválido.");
  if (input.finish !== null && !FINISHES.includes(input.finish as Finish)) throw new LedgerError("Acabado inválido.");
  const rewardCents = Math.round(Number(input.rewardCents));
  if (!Number.isInteger(rewardCents) || rewardCents < BOUNTY_MIN_REWARD_CENTS || rewardCents > BOUNTY_MAX_REWARD_CENTS) {
    throw new LedgerError(`La recompensa debe estar entre ${formatMXN(BOUNTY_MIN_REWARD_CENTS)} y ${formatMXN(BOUNTY_MAX_REWARD_CENTS)}.`);
  }
  if (!BOUNTY_VALIDITY_DAYS.includes(input.validityDays as (typeof BOUNTY_VALIDITY_DAYS)[number])) throw new LedgerError("Vigencia inválida (7, 14 o 30 días).");
  const store = await db.store.findFirst({ where: { id: input.storeId, active: true } });
  if (!store) throw new LedgerError("Selecciona una tienda afiliada para la entrega.");
  const openCount = await db.bounty.count({ where: { requesterId: user.id, status: { in: ["OPEN", "CLAIMED", "READY_FOR_PICKUP"] } } });
  if (openCount >= BOUNTY_MAX_OPEN_PER_USER) throw new LedgerError(`Puedes tener hasta ${BOUNTY_MAX_OPEN_PER_USER} bounties activos a la vez.`);

  const { catalog, finishes } = await resolveCatalogPrinting(input);
  if (input.finish && finishes && !finishes.includes(input.finish as Finish)) throw new LedgerError("Esa impresión no existe con ese acabado.");

  const note = input.note?.trim().slice(0, 240) || null;
  const bounty = await db.$transaction(async (tx) => {
    const created = await tx.bounty.create({
      data: {
        code: bountyCode(),
        requesterId: user.id,
        catalogId: catalog.id,
        minCondition: input.minCondition as Condition,
        language: (input.language as Language | null) ?? null,
        finish: (input.finish as Finish | null) ?? null,
        rewardCents,
        storeId: store.id,
        note,
        expiresAt: new Date(Date.now() + input.validityDays * 24 * HOUR),
      },
    });
    await postLedgerEntryForUser(tx, user.id, {
      amountCents: -rewardCents,
      type: "BOUNTY_HOLD",
      description: `Recompensa retenida · Se Busca ${catalog.name} (${created.code})`,
      bountyId: created.id,
    });
    return created;
  });
  return bounty;
}

export async function cancelBounty(user: CurrentUser, bountyId: string) {
  const bounty = await db.$transaction(async (tx) => {
    const b = await tx.bounty.findUnique({ where: { id: bountyId }, include: { catalog: true } });
    if (!b) throw new DomainError("Bounty no encontrado.", 404);
    if (b.requesterId !== user.id && user.role !== "SUPER_ADMIN") throw new DomainError("Solo quien publicó el bounty puede cancelarlo.", 422);
    if (b.status !== "OPEN") {
      throw new DomainError(
        b.status === "CLAIMED" ? "Un cazador ya reclamó este bounty; no puede cancelarse mientras su ventana de depósito siga abierta." : "Este bounty ya está cerrado.",
        409,
      );
    }
    const claimed = await tx.bounty.updateMany({
      where: { id: b.id, status: "OPEN" },
      data: { status: "CANCELLED", cancelReason: user.role === "SUPER_ADMIN" && b.requesterId !== user.id ? "Cancelado por administración" : "Cancelado por el solicitante" },
    });
    if (claimed.count !== 1) throw new DomainError("El bounty cambió de estado; recarga la página.", 409);
    await postLedgerEntryForUser(tx, b.requesterId, {
      amountCents: b.rewardCents,
      type: "BOUNTY_REFUND",
      description: `Reembolso de recompensa · ${b.catalog.name} (${b.code})`,
      bountyId: b.id,
    });
    return b;
  });
  return { ok: true as const, message: `Bounty cancelado. Se reembolsaron ${formatMXN(bounty.rewardCents)} a tu Wallet.` };
}

/* ------------------------------ Hunter: claim / abandon ------------------------------ */

/**
 * Atomic OPEN → CLAIMED. Store staff may claim on behalf of their store's official account
 * (paid into the store wallet) when the bounty is delivered at their own store.
 */
export async function claimBounty(user: CurrentUser, bountyId: string, opts: { asStore?: boolean } = {}) {
  assertActiveUser(user);
  const bounty = await db.bounty.findUnique({ where: { id: bountyId }, include: { catalog: true, store: true } });
  if (!bounty) throw new DomainError("Bounty no encontrado.", 404);

  let hunterId = user.id;
  if (opts.asStore) {
    if (user.role !== "STORE_STAFF" || !user.storeId) throw new DomainError("Solo el staff de tienda puede reclamar a nombre de su tienda.", 422);
    if (bounty.storeId !== user.storeId) throw new DomainError(`Este bounty se entrega en ${bounty.store.name}; tu tienda no puede reclamarlo.`, 422);
    hunterId = (await ensureStoreAccount(user.storeId)).id;
  } else if (user.reputation < MIN_REPUTATION_TO_CLAIM) {
    throw new DomainError(`Tu reputación (${user.reputation}) es menor a ${MIN_REPUTATION_TO_CLAIM}. Completa entregas pendientes para volver a cazar bounties.`, 422);
  }
  if (bounty.requesterId === hunterId) throw new DomainError("No puedes reclamar tu propio bounty.", 422);
  if (bounty.status !== "OPEN") throw new DomainError("Otro cazador ya reclamó este bounty.", 409);
  if (bounty.expiresAt <= new Date()) throw new DomainError("Este bounty ya venció.", 409);
  const activeClaims = await db.bounty.count({ where: { hunterId, status: "CLAIMED" } });
  if (activeClaims >= BOUNTY_MAX_ACTIVE_CLAIMS) throw new DomainError(`Ya tienes ${BOUNTY_MAX_ACTIVE_CLAIMS} bounties reclamados sin depositar. Deposita alguno primero.`, 422);

  const now = new Date();
  const code = bountyDepositCode();
  const depositDueAt = new Date(now.getTime() + BOUNTY_CLAIM_WINDOW_HOURS * HOUR);
  const claimed = await db.bounty.updateMany({
    where: { id: bounty.id, status: "OPEN", hunterId: null, expiresAt: { gt: now } },
    data: { status: "CLAIMED", hunterId, claimedAt: now, depositCode: code, depositDueAt },
  });
  if (claimed.count !== 1) throw new DomainError("Otro cazador ya reclamó este bounty.", 409);

  await notifications.notify([
    {
      userId: bounty.requesterId,
      event: "BOUNTY_CLAIMED",
      title: "¡Alguien tiene tu carta!",
      body: `Un cazador reclamó tu bounty de ${bounty.catalog.name}. Tiene ${BOUNTY_CLAIM_WINDOW_HOURS} h para depositarla en ${bounty.store.name}.`,
      href: `/bounties/${bounty.id}`,
      data: { bountyCode: bounty.code },
    },
  ]);
  return { id: bounty.id, depositCode: code, depositDueAt: depositDueAt.toISOString(), storeName: bounty.store.name, storeAddress: bounty.store.address };
}

/** The hunter voluntarily gives the claim back before depositing (smaller penalty than a no-show). */
export async function abandonBountyClaim(user: CurrentUser, bountyId: string) {
  const bounty = await db.bounty.findUnique({ where: { id: bountyId }, include: { catalog: true } });
  if (!bounty) throw new DomainError("Bounty no encontrado.", 404);
  const storeAccountId = user.role === "STORE_STAFF" && user.storeId ? (await db.store.findUnique({ where: { id: user.storeId } }))?.accountUserId : null;
  if (bounty.hunterId !== user.id && (!storeAccountId || bounty.hunterId !== storeAccountId)) throw new DomainError("No eres el cazador de este bounty.", 422);
  if (bounty.status !== "CLAIMED") throw new DomainError("Este bounty ya no está reclamado.", 409);

  const stillValid = bounty.expiresAt > new Date();
  const message = await db.$transaction(async (tx) => {
    const released = await tx.bounty.updateMany({
      where: { id: bounty.id, status: "CLAIMED", hunterId: bounty.hunterId },
      data: stillValid
        ? { status: "OPEN", hunterId: null, claimedAt: null, depositCode: null, depositDueAt: null }
        : { status: "EXPIRED", cancelReason: "El cazador liberó el bounty después de su vigencia" },
    });
    if (released.count !== 1) throw new DomainError("El bounty cambió de estado; recarga la página.", 409);
    await lowerReputation(tx, bounty.hunterId!, BOUNTY_ABANDON_PENALTY);
    if (!stillValid) {
      await postLedgerEntryForUser(tx, bounty.requesterId, {
        amountCents: bounty.rewardCents,
        type: "BOUNTY_REFUND",
        description: `Reembolso de recompensa · ${bounty.catalog.name} (${bounty.code}) venció`,
        bountyId: bounty.id,
      });
    }
    return stillValid ? "Liberaste el bounty; vuelve a estar disponible para otros cazadores." : "Liberaste el bounty; como ya había vencido, se reembolsó al solicitante.";
  });
  await notifications.notify([
    {
      userId: bounty.requesterId,
      event: "BOUNTY_CLAIM_LAPSED",
      title: stillValid ? "Tu bounty volvió a estar abierto" : "Tu bounty venció",
      body: stillValid ? `El cazador de ${bounty.catalog.name} liberó su reclamo. Tu recompensa sigue publicada.` : `Se reembolsaron ${formatMXN(bounty.rewardCents)} a tu Wallet.`,
      href: `/bounties/${bounty.id}`,
    },
  ]);
  return { ok: true as const, message };
}

/* ------------------------------ Counter (store staff) ------------------------------ */

export type BountyCounterView = Awaited<ReturnType<typeof bountyCounterLookup>>;

export async function bountyCounterLookup(staff: CurrentUser, code: string) {
  const bounty = await db.bounty.findFirst({
    where: { OR: [{ depositCode: code }, { pickupCode: code }, { code }] },
    include: { catalog: true, store: true, requester: true, hunter: true },
  });
  if (!bounty) throw new DomainError(`No se encontró ningún bounty con el código ${code}.`, 404);
  if (staff.role === "STORE_STAFF" && bounty.storeId !== staff.storeId) throw new DomainError(`El bounty ${bounty.code} se entrega en ${bounty.store.name}, no en esta tienda.`, 422);
  const kind: "DEPOSIT" | "PICKUP" = bounty.depositCode === code ? "DEPOSIT" : bounty.pickupCode === code ? "PICKUP" : bounty.status === "CLAIMED" ? "DEPOSIT" : "PICKUP";
  const settings = await getSettings();
  const fee = feeFor(bounty.rewardCents, settings.escrowFeeBps);
  return {
    kind,
    bounty: {
      id: bounty.id,
      code: bounty.code,
      status: bounty.status,
      game: bounty.catalog.game as Game,
      cardName: bounty.catalog.name,
      setName: bounty.catalog.setName,
      setCode: bounty.catalog.setCode,
      collectorNumber: bounty.catalog.collectorNumber,
      imageUrl: bounty.catalog.imageUrl,
      minCondition: bounty.minCondition,
      language: bounty.language,
      finish: bounty.finish,
      rewardCents: bounty.rewardCents,
      feeCents: bounty.status === "COMPLETED" ? bounty.feeCents : fee,
      depositDueAt: bounty.depositDueAt?.toISOString() ?? null,
      pickupDueAt: bounty.pickupDueAt?.toISOString() ?? null,
      deliveredCondition: bounty.deliveredCondition,
      deliveredLanguage: bounty.deliveredLanguage,
      deliveredFinish: bounty.deliveredFinish,
      releaseReason: bounty.releaseReason,
      pickedUp: Boolean(bounty.pickedUpAt),
      requesterName: bounty.requester.name ?? bounty.requester.email ?? "Solicitante",
      hunterName: bounty.hunter ? (bounty.hunter.name ?? bounty.hunter.email ?? "Cazador") : null,
      storeName: bounty.store.name,
    },
  };
}

async function staffBounty(tx: Tx, staff: CurrentUser, bountyId: string) {
  const b = await tx.bounty.findUnique({ where: { id: bountyId }, include: { catalog: true, store: true, hunter: true } });
  if (!b) throw new DomainError("Bounty no encontrado.", 404);
  if (staff.role === "STORE_STAFF" && b.storeId !== staff.storeId) throw new DomainError("Este bounty pertenece a otra tienda.", 422);
  return b;
}

/**
 * Staff inspected the card the hunter brought. It must satisfy the bounty's minimums;
 * the real condition/language/finish are recorded for the buyer.
 */
export async function confirmBountyDeposit(staff: CurrentUser, bountyId: string, delivered: { condition: string; language: string; finish: string }) {
  if (!CONDITIONS.includes(delivered.condition as Condition) || !LANGUAGES.includes(delivered.language as Language) || !FINISHES.includes(delivered.finish as Finish)) {
    throw new LedgerError("Indica la condición, idioma y acabado reales de la carta.");
  }
  const settings = await getSettings();
  const result = await db.$transaction(async (tx) => {
    const b = await staffBounty(tx, staff, bountyId);
    if (b.status !== "CLAIMED") throw new DomainError(b.status === "OPEN" ? "Este bounty no tiene un cazador activo (su ventana pudo haber vencido)." : "Este bounty ya no espera depósito.", 409);
    if (!meetsCondition(delivered.condition, b.minCondition)) {
      throw new DomainError(`No cumple: el bounty pide ${b.minCondition} o mejor (${CONDITION_LABEL[b.minCondition]}) y la carta está ${delivered.condition}. Devuélvela al cazador.`, 422);
    }
    if (b.language && delivered.language !== b.language) throw new DomainError(`No cumple: el bounty pide idioma ${LANGUAGE_LABEL[b.language]}. Devuélvela al cazador.`, 422);
    if (b.finish && delivered.finish !== b.finish) throw new DomainError(`No cumple: el bounty pide acabado ${b.finish === "FOIL" ? "Foil" : "Normal"}. Devuélvela al cazador.`, 422);

    const now = new Date();
    const pickupCode = bountyPickupCode();
    const updated = await tx.bounty.updateMany({
      where: { id: b.id, status: "CLAIMED", hunterId: b.hunterId },
      data: {
        status: "READY_FOR_PICKUP",
        depositedAt: now,
        validatedById: staff.id,
        deliveredCondition: delivered.condition as Condition,
        deliveredLanguage: delivered.language as Language,
        deliveredFinish: delivered.finish as Finish,
        pickupCode,
        pickupPin: randomPin(),
        pickupDueAt: new Date(now.getTime() + settings.pickupWindowHours * HOUR),
      },
    });
    if (updated.count !== 1) throw new DomainError("El bounty cambió de estado; vuelve a escanear el código.", 409);
    return b;
  });

  await notifications.notify([
    {
      userId: result.requesterId,
      event: "BOUNTY_READY",
      title: "¡Tu bounty está listo para recoger!",
      body: `${result.catalog.name} (${delivered.condition}) ya está en ${result.store.name}. Lleva tu QR de retiro y tu PIN.`,
      href: `/bounties/${result.id}`,
      data: { bountyCode: result.code },
    },
    ...(result.hunterId
      ? [
          {
            userId: result.hunterId,
            event: "BOUNTY_READY" as const,
            title: "Carta recibida en tienda",
            body: `${result.store.name} validó tu ${result.catalog.name}. Cobras la recompensa cuando el solicitante la recoja.`,
            href: `/bounties/${result.id}`,
          },
        ]
      : []),
  ]);
  return { ok: true as const, message: `${result.catalog.name} validada. Bounty ${result.code} listo para recoger.` };
}

export async function rejectBountyDeposit(staff: CurrentUser, bountyId: string, reason: string) {
  const b = await db.$transaction((tx) => staffBounty(tx, staff, bountyId));
  if (b.status !== "CLAIMED" || !b.hunterId) throw new DomainError("Este bounty no espera depósito.", 409);
  const why = reason.trim().slice(0, 200) || "La carta no cumple los requisitos del bounty.";
  await notifications.notify([
    {
      userId: b.hunterId,
      event: "BOUNTY_DEPOSIT_REJECTED",
      title: "La tienda no aceptó la carta",
      body: `${b.store.name}: ${why} Aún puedes traer una copia que cumpla (${requirementText(b)}) antes de que venza tu ventana.`,
      href: `/bounties/${b.id}`,
    },
  ]);
  return { ok: true as const, message: "Se avisó al cazador. Devuélvele la carta." };
}

function bountyXp(b: { id: string; hunterId: string | null }): AwardXpInput[] {
  return b.hunterId ? [{ userId: b.hunterId, event: "BOUNTY_HUNTED", bountyId: b.id }] : [];
}

async function payHunter(
  tx: Tx,
  b: { id: string; code: string; rewardCents: number; hunterId: string | null; catalog: { name: string } },
  reason: "PICKUP_PIN" | "AUTO_EXPIRY",
  settings: Settings,
) {
  if (!b.hunterId) throw new LedgerError("El bounty no tiene cazador.");
  const hunter = await tx.user.findUniqueOrThrow({ where: { id: b.hunterId } });
  const fee = feeFor(b.rewardCents, settings.escrowFeeBps);
  const tax = withholdingFor(b.rewardCents, hunter, settings);
  const payout = b.rewardCents - fee - tax.totalCents;
  const now = new Date();
  const closed = await tx.bounty.updateMany({
    where: { id: b.id, status: "READY_FOR_PICKUP" },
    data: {
      status: "COMPLETED",
      completedAt: now,
      releaseReason: reason,
      feeCents: fee,
      taxWithheldCents: tax.totalCents,
      ...(reason === "PICKUP_PIN" ? { pickedUpAt: now } : {}),
    },
  });
  if (closed.count !== 1) throw new DomainError("Este bounty ya fue cerrado.", 409);
  await postLedgerEntryForUser(tx, b.hunterId, {
    amountCents: payout,
    type: "SALE_PAYOUT",
    description: `Recompensa ${b.catalog.name} (${b.code}) · −${formatMXN(fee)} comisión${tax.totalCents ? `, −${formatMXN(tax.totalCents)} retención` : ""}`,
    bountyId: b.id,
    taxWithheldCents: tax.totalCents,
  });
  await rewardReputation(tx, b.hunterId);
  return { payout, fee, tax: tax.totalCents };
}

export async function confirmBountyPickup(staff: CurrentUser, bountyId: string, pin: string) {
  const outbox: NotificationInput[] = [];
  const xp: AwardXpInput[] = [];
  const settings = await getSettings();
  const message = await db.$transaction(async (tx) => {
    const b = await staffBounty(tx, staff, bountyId);
    if (b.status === "CLAIMED" || b.status === "OPEN") throw new DomainError("El cazador aún no deposita la carta.", 409);
    if (b.pickedUpAt) throw new DomainError("Esta carta ya fue entregada.", 409);
    if (b.status === "CANCELLED" || b.status === "EXPIRED") throw new DomainError("Este bounty está cerrado; no entregues nada.", 409);
    if (b.pickupPin !== pin.trim()) throw new DomainError("PIN incorrecto. Pide al solicitante su PIN de 4 dígitos.", 422);

    if (b.status === "COMPLETED") {
      const marked = await tx.bounty.updateMany({ where: { id: b.id, pickedUpAt: null }, data: { pickedUpAt: new Date() } });
      if (marked.count !== 1) throw new DomainError("Esta carta ya fue entregada.", 409);
      return "Carta entregada. La recompensa ya se había liberado al cazador por vencimiento.";
    }
    const { payout } = await payHunter(tx, b, "PICKUP_PIN", settings);
    xp.push(...bountyXp(b), { userId: b.requesterId, event: "BOUNTY_FULFILLED", bountyId: b.id });
    if (b.hunterId) {
      outbox.push({
        userId: b.hunterId,
        event: "BOUNTY_COMPLETED",
        title: "¡Cobraste un bounty!",
        body: `El solicitante recogió ${b.catalog.name}. Recibiste ${formatMXN(payout)} en tu Wallet.`,
        href: `/bounties/${b.id}`,
      });
    }
    return `Entrega completada. Se liberaron ${formatMXN(payout)} al cazador.`;
  });
  await notifications.notify(outbox);
  await grantXp(xp);
  return { ok: true as const, message };
}

/* ------------------------------ Cron ------------------------------ */

export async function processBounties(now = new Date()) {
  const outbox: NotificationInput[] = [];
  const settings = await getSettings();
  const summary = { expired: [] as string[], lapsed: [] as string[], autoReleased: [] as string[], errors: [] as string[] };

  const lapsed = await db.bounty.findMany({ where: { status: "CLAIMED", depositDueAt: { lte: now } }, include: { catalog: true } });
  for (const b of lapsed) {
    try {
      const reopened = b.expiresAt > now;
      await db.$transaction(async (tx) => {
        const done = await tx.bounty.updateMany({
          where: { id: b.id, status: "CLAIMED", hunterId: b.hunterId },
          data: reopened
            ? { status: "OPEN", hunterId: null, claimedAt: null, depositCode: null, depositDueAt: null, missedClaims: { increment: 1 } }
            : { status: "EXPIRED", missedClaims: { increment: 1 }, cancelReason: "El cazador no depositó y el bounty venció" },
        });
        if (done.count !== 1) throw new DomainError("estado cambiado", 409);
        if (b.hunterId) await penalizeNoShow(tx, b.hunterId, BOUNTY_NO_SHOW_PENALTY);
        if (!reopened) {
          await postLedgerEntryForUser(tx, b.requesterId, {
            amountCents: b.rewardCents,
            type: "BOUNTY_REFUND",
            description: `Reembolso de recompensa · ${b.catalog.name} (${b.code}) venció`,
            bountyId: b.id,
          });
        }
      });
      summary.lapsed.push(b.code);
      if (b.hunterId) {
        outbox.push({
          userId: b.hunterId,
          event: "BOUNTY_CLAIM_LAPSED",
          title: "Se venció tu reclamo de bounty",
          body: `No depositaste ${b.catalog.name} en ${BOUNTY_CLAIM_WINDOW_HOURS} h. Tu reputación bajó ${BOUNTY_NO_SHOW_PENALTY} puntos.`,
          href: `/bounties/${b.id}`,
        });
      }
      outbox.push({
        userId: b.requesterId,
        event: reopened ? "BOUNTY_CLAIM_LAPSED" : "BOUNTY_EXPIRED",
        title: reopened ? "Tu bounty volvió a estar abierto" : "Tu bounty venció",
        body: reopened
          ? `El cazador no depositó ${b.catalog.name} a tiempo. Tu recompensa de ${formatMXN(b.rewardCents)} sigue publicada.`
          : `Nadie entregó ${b.catalog.name}. Se reembolsaron ${formatMXN(b.rewardCents)} a tu Wallet.`,
        href: `/bounties/${b.id}`,
      });
    } catch (error) {
      if (!(error instanceof DomainError && error.status === 409)) summary.errors.push(`${b.code}: ${error instanceof Error ? error.message : "error"}`);
    }
  }

  const expired = await db.bounty.findMany({ where: { status: "OPEN", expiresAt: { lte: now } }, include: { catalog: true } });
  for (const b of expired) {
    try {
      await db.$transaction(async (tx) => {
        const done = await tx.bounty.updateMany({ where: { id: b.id, status: "OPEN" }, data: { status: "EXPIRED", cancelReason: "Venció sin entregas" } });
        if (done.count !== 1) throw new DomainError("estado cambiado", 409);
        await postLedgerEntryForUser(tx, b.requesterId, {
          amountCents: b.rewardCents,
          type: "BOUNTY_REFUND",
          description: `Reembolso de recompensa · ${b.catalog.name} (${b.code}) venció`,
          bountyId: b.id,
        });
      });
      summary.expired.push(b.code);
      outbox.push({
        userId: b.requesterId,
        event: "BOUNTY_EXPIRED",
        title: "Tu bounty venció",
        body: `Nadie entregó ${b.catalog.name}. Se reembolsaron ${formatMXN(b.rewardCents)} a tu Wallet.`,
        href: `/bounties/${b.id}`,
      });
    } catch (error) {
      if (!(error instanceof DomainError && error.status === 409)) summary.errors.push(`${b.code}: ${error instanceof Error ? error.message : "error"}`);
    }
  }

  const unclaimed = await db.bounty.findMany({ where: { status: "READY_FOR_PICKUP", pickupDueAt: { lte: now } }, include: { catalog: true } });
  for (const b of unclaimed) {
    try {
      const { payout } = await db.$transaction((tx) => payHunter(tx, b, "AUTO_EXPIRY", settings));
      summary.autoReleased.push(b.code);
      await grantXp(bountyXp(b));
      if (b.hunterId) {
        outbox.push({
          userId: b.hunterId,
          event: "BOUNTY_AUTO_RELEASED",
          title: "Recompensa liberada",
          body: `El solicitante no recogió ${b.catalog.name} a tiempo; recibiste ${formatMXN(payout)}.`,
          href: `/bounties/${b.id}`,
        });
      }
      outbox.push({
        userId: b.requesterId,
        event: "BOUNTY_AUTO_RELEASED",
        title: "Tu carta sigue en tienda",
        body: `La ventana de recolección de ${b.catalog.name} terminó y la recompensa se pagó al cazador. Aún puedes recogerla con tu PIN.`,
        href: `/bounties/${b.id}`,
      });
    } catch (error) {
      if (!(error instanceof DomainError && error.status === 409)) summary.errors.push(`${b.code}: ${error instanceof Error ? error.message : "error"}`);
    }
  }

  await notifications.notifyNow(outbox);
  return summary;
}

/* ------------------------------ Queries ------------------------------ */

export type BountyBoardFilters = { game?: string; q?: string; minRewardCents?: number; maxRewardCents?: number; sort?: "reward" | "recent" | "ending" };

export async function bountyBoard(filters: BountyBoardFilters) {
  const where: Prisma.BountyWhereInput = {
    status: "OPEN",
    expiresAt: { gt: new Date() },
    ...(filters.game ? { catalog: { game: filters.game as Game } } : {}),
    ...(filters.q ? { catalog: { ...(filters.game ? { game: filters.game as Game } : {}), name: { contains: filters.q, mode: "insensitive" } } } : {}),
    ...(filters.minRewardCents || filters.maxRewardCents
      ? { rewardCents: { ...(filters.minRewardCents ? { gte: filters.minRewardCents } : {}), ...(filters.maxRewardCents ? { lte: filters.maxRewardCents } : {}) } }
      : {}),
  };
  const orderBy: Prisma.BountyOrderByWithRelationInput =
    filters.sort === "recent" ? { createdAt: "desc" } : filters.sort === "ending" ? { expiresAt: "asc" } : { rewardCents: "desc" };
  return db.bounty.findMany({ where, orderBy, include: { catalog: true, store: true, requester: true }, take: 120 });
}

export async function myBounties(userId: string, storeAccountId: string | null) {
  const hunterIds = storeAccountId ? [userId, storeAccountId] : [userId];
  const [requested, hunting] = await Promise.all([
    db.bounty.findMany({ where: { requesterId: userId }, include: { catalog: true, store: true, hunter: true }, orderBy: { createdAt: "desc" }, take: 60 }),
    db.bounty.findMany({ where: { hunterId: { in: hunterIds } }, include: { catalog: true, store: true, requester: true }, orderBy: { updatedAt: "desc" }, take: 60 }),
  ]);
  return { requested, hunting };
}

export function bountyRequirement(b: { minCondition: string; language: string | null; finish: string | null }) {
  return requirementText(b);
}
