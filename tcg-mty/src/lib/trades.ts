import "server-only";
import type { Prisma, TradeSide } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { DomainError, LedgerError, postLedgerEntryForUser } from "@/lib/ledger";
import { randomPin, tradeCode, tradeDepositCode, tradePickupCode } from "@/lib/codes";
import { formatMXN } from "@/lib/config";
import { unlockedListingWhere } from "@/lib/listings";
import { getSettings, type Settings } from "@/lib/settings";
import { notifications, type NotificationInput } from "@/lib/notifications";
import { MIN_REPUTATION_TO_TRADE, TRADE_NO_SHOW_PENALTY, penalizeNoShow, rewardReputation } from "@/lib/reputation";
import type { CurrentUser } from "@/lib/session";
import { grantXp, type AwardXpInput } from "@/lib/xp";

type Tx = Prisma.TransactionClient;

const HOUR = 3600_000;
export const TRADE_PROPOSAL_TTL_HOURS = 24;
export const TRADE_DEPOSIT_WINDOW_HOURS = 72;
export const TRADE_MAX_ITEMS_PER_SIDE = 12;
export const TRADE_MAX_CASH_CENTS = 5_000_000;
export const TRADE_MAX_REVISIONS = 10;

export type TradeLine = { listingId: string; quantity: number };
export type TradeTerms = { initiatorItems: TradeLine[]; counterpartyItems: TradeLine[]; cashDeltaCents: number; storeId: string; message?: string | null };

export const OPEN_TRADE_STATUSES = ["PROPOSED", "COUNTERED"] as const;
export const LIVE_TRADE_STATUSES = ["PROPOSED", "COUNTERED", "AWAITING_DEPOSITS", "READY_FOR_SWAP"] as const;

export function otherSide(side: TradeSide): TradeSide {
  return side === "INITIATOR" ? "COUNTERPARTY" : "INITIATOR";
}

export function sideOf(trade: { initiatorId: string; counterpartyId: string }, userId: string): TradeSide | null {
  if (trade.initiatorId === userId) return "INITIATOR";
  if (trade.counterpartyId === userId) return "COUNTERPARTY";
  return null;
}

/** Who pays cash and how much. cashDelta > 0: initiator pays; < 0: counterparty pays. */
export function cashFlow(trade: { initiatorId: string; counterpartyId: string; cashDeltaCents: number }) {
  if (trade.cashDeltaCents === 0) return null;
  return trade.cashDeltaCents > 0
    ? { payerId: trade.initiatorId, payeeId: trade.counterpartyId, payerSide: "INITIATOR" as TradeSide, amountCents: trade.cashDeltaCents }
    : { payerId: trade.counterpartyId, payeeId: trade.initiatorId, payerSide: "COUNTERPARTY" as TradeSide, amountCents: -trade.cashDeltaCents };
}

function normalizeLines(lines: unknown): TradeLine[] {
  if (!Array.isArray(lines)) return [];
  const merged = new Map<string, number>();
  for (const raw of lines) {
    const line = raw as Partial<TradeLine>;
    if (typeof line?.listingId !== "string" || !line.listingId) continue;
    const q = Math.floor(Number(line.quantity ?? 1));
    if (!Number.isInteger(q) || q < 1) throw new LedgerError("Cantidad inválida en una de las cartas.");
    merged.set(line.listingId, (merged.get(line.listingId) ?? 0) + q);
  }
  return [...merged].map(([listingId, quantity]) => ({ listingId, quantity }));
}

/** Validates both lots against live inventory and returns the snapshot rows. */
async function validateTerms(client: Tx | typeof db, initiatorId: string, counterpartyId: string, terms: TradeTerms) {
  const initiatorItems = normalizeLines(terms.initiatorItems);
  const counterpartyItems = normalizeLines(terms.counterpartyItems);
  if (initiatorItems.length === 0 || counterpartyItems.length === 0) throw new LedgerError("Cada lado del intercambio debe incluir al menos una carta.");
  if (initiatorItems.length > TRADE_MAX_ITEMS_PER_SIDE || counterpartyItems.length > TRADE_MAX_ITEMS_PER_SIDE) {
    throw new LedgerError(`Máximo ${TRADE_MAX_ITEMS_PER_SIDE} publicaciones distintas por lado.`);
  }
  const cash = Math.round(Number(terms.cashDeltaCents) || 0);
  if (!Number.isInteger(cash) || Math.abs(cash) > TRADE_MAX_CASH_CENTS) throw new LedgerError(`El efectivo custodiado debe ser como máximo ${formatMXN(TRADE_MAX_CASH_CENTS)}.`);
  if (cash !== 0 && Math.abs(cash) < 100) throw new LedgerError("El efectivo mínimo es $1 MXN.");
  const store = await client.store.findFirst({ where: { id: terms.storeId, active: true } });
  if (!store) throw new LedgerError("Selecciona una tienda afiliada para el intercambio.");

  const now = new Date();
  const ids = [...initiatorItems, ...counterpartyItems].map((l) => l.listingId);
  if (new Set(ids).size !== ids.length) throw new LedgerError("Una publicación no puede estar en ambos lados.");
  const listings = await client.listing.findMany({
    where: { id: { in: ids }, status: "ACTIVE", officialStoreId: null, ...unlockedListingWhere(now) },
    include: { catalog: true },
  });
  const byId = new Map(listings.map((l) => [l.id, l]));
  const rows: { listingId: string; side: TradeSide; quantity: number; unitPriceCents: number }[] = [];
  for (const [side, lines, ownerId] of [
    ["INITIATOR", initiatorItems, initiatorId],
    ["COUNTERPARTY", counterpartyItems, counterpartyId],
  ] as const) {
    for (const line of lines) {
      const l = byId.get(line.listingId);
      if (!l || l.sellerId !== ownerId) throw new LedgerError("Una de las cartas ya no está disponible o no pertenece a ese usuario.");
      if (l.quantity < line.quantity) throw new LedgerError(`${l.catalog.name}: solo hay ${l.quantity} disponible(s).`);
      rows.push({ listingId: l.id, side, quantity: line.quantity, unitPriceCents: l.priceCents });
    }
  }
  return { rows, cash, store, listings };
}

async function walletBalance(client: Tx | typeof db, userId: string) {
  return (await client.wallet.findUnique({ where: { userId } }))?.balanceCents ?? 0;
}

function revisionSnapshot(rows: { listingId: string; side: TradeSide; quantity: number; unitPriceCents: number }[]) {
  return rows.map((r) => ({ listingId: r.listingId, side: r.side, quantity: r.quantity, unitPriceCents: r.unitPriceCents }));
}

async function assertTrader(userId: string, label: string) {
  const u = await db.user.findUnique({ where: { id: userId } });
  if (!u || u.suspendedAt) throw new DomainError(`${label} no puede intercambiar en este momento.`, 422);
  if (u.reputation < MIN_REPUTATION_TO_TRADE) throw new DomainError(`${label} tiene reputación menor a ${MIN_REPUTATION_TO_TRADE} y no puede intercambiar.`, 422);
  return u;
}

function displayName(u: { name: string | null; handle: string | null }) {
  return u.handle ? `@${u.handle}` : (u.name ?? "Un usuario");
}

/* ------------------------------ Proposal lifecycle ------------------------------ */

export async function proposeTrade(user: CurrentUser, input: { counterpartyId: string; offered: TradeLine[]; requested: TradeLine[]; cashDeltaCents: number; storeId: string; message?: string | null }) {
  if (!input.counterpartyId || input.counterpartyId === user.id) throw new LedgerError("Elige a otro usuario para intercambiar.");
  await assertTrader(user.id, "Tu cuenta");
  const counterparty = await assertTrader(input.counterpartyId, "El otro usuario");
  if (await db.store.findFirst({ where: { accountUserId: counterparty.id } })) throw new LedgerError("Las tiendas oficiales no participan en intercambios P2P.");
  const terms: TradeTerms = { initiatorItems: input.offered, counterpartyItems: input.requested, cashDeltaCents: input.cashDeltaCents, storeId: input.storeId, message: input.message };
  const { rows, cash, store } = await validateTerms(db, user.id, input.counterpartyId, terms);
  const settings = await getSettings();
  const needed = settings.tradeFeeCents + Math.max(cash, 0);
  const balance = await walletBalance(db, user.id);
  if (balance < needed) {
    throw new LedgerError(`Necesitas ${formatMXN(needed)} en tu Wallet (comisión ${formatMXN(settings.tradeFeeCents)}${cash > 0 ? ` + ${formatMXN(cash)} de efectivo` : ""}). Tienes ${formatMXN(balance)}.`);
  }
  const pendingBetween = await db.trade.count({
    where: { status: { in: [...OPEN_TRADE_STATUSES] }, OR: [{ initiatorId: user.id, counterpartyId: input.counterpartyId }, { initiatorId: input.counterpartyId, counterpartyId: user.id }] },
  });
  if (pendingBetween >= 3) throw new LedgerError("Ya tienes 3 propuestas abiertas con este usuario. Espera respuesta o cancela alguna.");

  const message = input.message?.trim().slice(0, 300) || null;
  const trade = await db.trade.create({
    data: {
      code: tradeCode(),
      initiatorId: user.id,
      counterpartyId: input.counterpartyId,
      storeId: store.id,
      cashDeltaCents: cash,
      turn: "COUNTERPARTY",
      message,
      expiresAt: new Date(Date.now() + TRADE_PROPOSAL_TTL_HOURS * HOUR),
      items: { create: rows },
      revisions: { create: { revision: 1, actorSide: "INITIATOR", cashDeltaCents: cash, items: revisionSnapshot(rows), message } },
    },
  });
  await notifications.notify([
    {
      userId: input.counterpartyId,
      event: "TRADE_PROPOSED",
      title: "Nueva propuesta de intercambio",
      body: `${displayName(user)} te propone un intercambio de ${rows.filter((r) => r.side === "INITIATOR").length} por ${rows.filter((r) => r.side === "COUNTERPARTY").length} carta(s)${cash ? ` con ${formatMXN(Math.abs(cash))} en efectivo custodiado` : ""}. Tienes ${TRADE_PROPOSAL_TTL_HOURS} h para responder.`,
      href: `/intercambios/${trade.id}`,
      data: { tradeCode: trade.code },
    },
  ]);
  return trade;
}

async function loadForActor(tradeId: string, user: CurrentUser) {
  const trade = await db.trade.findUnique({ where: { id: tradeId }, include: { initiator: true, counterparty: true, store: true, items: { include: { listing: { include: { catalog: true } } } } } });
  if (!trade) throw new DomainError("Intercambio no encontrado.", 404);
  const side = sideOf(trade, user.id);
  if (!side) throw new DomainError("No participas en este intercambio.", 404);
  return { trade, side };
}

function assertNegotiable(trade: { status: string; expiresAt: Date; turn: TradeSide }, side: TradeSide, expectedRevision: number | undefined, revision: number) {
  if (!OPEN_TRADE_STATUSES.includes(trade.status as (typeof OPEN_TRADE_STATUSES)[number])) throw new DomainError("Esta propuesta ya no está abierta.", 409);
  if (trade.expiresAt <= new Date()) throw new DomainError("Esta propuesta ya venció.", 409);
  if (trade.turn !== side) throw new DomainError("Es turno del otro usuario de responder.", 409);
  if (expectedRevision !== undefined && expectedRevision !== revision) throw new DomainError("La propuesta cambió mientras la revisabas. Recarga para ver la versión actual.", 409);
}

export async function counterTrade(user: CurrentUser, tradeId: string, input: TradeTerms & { expectedRevision?: number }) {
  const { trade, side } = await loadForActor(tradeId, user);
  assertNegotiable(trade, side, input.expectedRevision, trade.revision);
  if (trade.revision >= TRADE_MAX_REVISIONS) throw new DomainError(`Se alcanzó el máximo de ${TRADE_MAX_REVISIONS} contraofertas. Acepta, rechaza o inicia una propuesta nueva.`, 422);
  const { rows, cash, store } = await validateTerms(db, trade.initiatorId, trade.counterpartyId, { ...input, storeId: input.storeId || trade.storeId });
  const settings = await getSettings();
  const actorPays = side === "INITIATOR" ? Math.max(cash, 0) : Math.max(-cash, 0);
  const balance = await walletBalance(db, user.id);
  if (balance < settings.tradeFeeCents + actorPays) throw new LedgerError(`Necesitas ${formatMXN(settings.tradeFeeCents + actorPays)} en tu Wallet para sostener esta contraoferta.`);

  const message = input.message?.trim().slice(0, 300) || null;
  const nextRevision = trade.revision + 1;
  await db.$transaction(async (tx) => {
    const moved = await tx.trade.updateMany({
      where: { id: trade.id, revision: trade.revision, turn: side, status: { in: [...OPEN_TRADE_STATUSES] } },
      data: {
        status: "COUNTERED",
        turn: otherSide(side),
        revision: nextRevision,
        cashDeltaCents: cash,
        storeId: store.id,
        message,
        expiresAt: new Date(Date.now() + TRADE_PROPOSAL_TTL_HOURS * HOUR),
      },
    });
    if (moved.count !== 1) throw new DomainError("La propuesta cambió mientras la editabas; recarga la página.", 409);
    await tx.tradeItem.deleteMany({ where: { tradeId: trade.id } });
    await tx.tradeItem.createMany({ data: rows.map((r) => ({ ...r, tradeId: trade.id })) });
    await tx.tradeRevision.create({ data: { tradeId: trade.id, revision: nextRevision, actorSide: side, cashDeltaCents: cash, items: revisionSnapshot(rows), message } });
  });
  const otherId = side === "INITIATOR" ? trade.counterpartyId : trade.initiatorId;
  await notifications.notify([
    {
      userId: otherId,
      event: "TRADE_COUNTERED",
      title: "Te enviaron una contraoferta",
      body: `${displayName(user)} ajustó el intercambio ${trade.code}${cash ? ` (efectivo: ${formatMXN(Math.abs(cash))})` : ""}. Tienes ${TRADE_PROPOSAL_TTL_HOURS} h para responder.`,
      href: `/intercambios/${trade.id}`,
    },
  ]);
  return { ok: true as const, message: "Contraoferta enviada." };
}

export async function rejectTrade(user: CurrentUser, tradeId: string) {
  const { trade, side } = await loadForActor(tradeId, user);
  assertNegotiable(trade, side, undefined, trade.revision);
  const done = await db.trade.updateMany({ where: { id: trade.id, turn: side, status: { in: [...OPEN_TRADE_STATUSES] } }, data: { status: "REJECTED", closedReason: "Rechazado" } });
  if (done.count !== 1) throw new DomainError("La propuesta ya no está abierta.", 409);
  await notifications.notify([
    {
      userId: side === "INITIATOR" ? trade.counterpartyId : trade.initiatorId,
      event: "TRADE_REJECTED",
      title: "Intercambio rechazado",
      body: `${displayName(user)} rechazó el intercambio ${trade.code}.`,
      href: `/intercambios/${trade.id}`,
    },
  ]);
  return { ok: true as const, message: "Propuesta rechazada." };
}

/** The party who sent the latest version withdraws it before the other side answers. */
export async function cancelTrade(user: CurrentUser, tradeId: string) {
  const { trade, side } = await loadForActor(tradeId, user);
  if (!OPEN_TRADE_STATUSES.includes(trade.status as (typeof OPEN_TRADE_STATUSES)[number])) throw new DomainError("Solo puedes retirar propuestas que aún no se aceptan.", 409);
  if (trade.turn === side) throw new DomainError("Es tu turno: rechaza la propuesta en lugar de retirarla.", 409);
  const done = await db.trade.updateMany({ where: { id: trade.id, turn: otherSide(side), status: { in: [...OPEN_TRADE_STATUSES] } }, data: { status: "CANCELLED", closedReason: "Retirado por quien propuso" } });
  if (done.count !== 1) throw new DomainError("La propuesta ya no está abierta.", 409);
  await notifications.notify([
    {
      userId: side === "INITIATOR" ? trade.counterpartyId : trade.initiatorId,
      event: "TRADE_CANCELLED",
      title: "Propuesta retirada",
      body: `${displayName(user)} retiró el intercambio ${trade.code}.`,
      href: `/intercambios/${trade.id}`,
    },
  ]);
  return { ok: true as const, message: "Propuesta retirada." };
}

/** Takes the traded units out of each listing; a listing whose stock is fully committed becomes LOCKED. */
async function lockItems(tx: Tx, tradeId: string, items: { listingId: string; quantity: number; listing: { sellerId: string } }[]) {
  const now = new Date();
  for (const item of items) {
    const taken = await tx.listing.updateMany({
      where: { id: item.listingId, sellerId: item.listing.sellerId, status: "ACTIVE", officialStoreId: null, quantity: { gte: item.quantity }, ...unlockedListingWhere(now) },
      data: { quantity: { decrement: item.quantity } },
    });
    if (taken.count !== 1) throw new DomainError("Una de las cartas del intercambio ya no está disponible (se vendió o se pausó). Envía una contraoferta.", 409);
    await tx.listing.updateMany({ where: { id: item.listingId, quantity: 0, status: "ACTIVE" }, data: { status: "LOCKED", lockedByTradeId: tradeId } });
  }
}

/** Gives the units back to their listings (trade failed or a lot was returned). */
async function unlockItems(tx: Tx, tradeId: string, items: { listingId: string; quantity: number }[]) {
  for (const item of items) {
    await tx.listing.update({ where: { id: item.listingId }, data: { quantity: { increment: item.quantity } } });
    await tx.listing.updateMany({ where: { id: item.listingId, lockedByTradeId: tradeId, status: "LOCKED" }, data: { status: "ACTIVE", lockedByTradeId: null } });
    await tx.listing.updateMany({ where: { id: item.listingId, status: "SOLD", quantity: { gt: 0 } }, data: { status: "ACTIVE" } });
  }
}

/** The traded units changed hands: release the lock (SOLD when nothing remains). */
async function finalizeItems(tx: Tx, tradeId: string, items: { listingId: string }[]) {
  for (const item of items) {
    await tx.listing.updateMany({ where: { id: item.listingId, lockedByTradeId: tradeId, quantity: 0 }, data: { status: "SOLD", lockedByTradeId: null } });
    await tx.listing.updateMany({ where: { id: item.listingId, lockedByTradeId: tradeId, quantity: { gt: 0 } }, data: { status: "ACTIVE", lockedByTradeId: null } });
  }
}

export async function acceptTrade(user: CurrentUser, tradeId: string, expectedRevision?: number) {
  const { trade, side } = await loadForActor(tradeId, user);
  assertNegotiable(trade, side, expectedRevision, trade.revision);
  await assertTrader(trade.initiatorId, "El iniciador");
  await assertTrader(trade.counterpartyId, "La contraparte");
  const settings = await getSettings();
  const fee = settings.tradeFeeCents;
  const now = new Date();
  const depositDueAt = new Date(now.getTime() + TRADE_DEPOSIT_WINDOW_HOURS * HOUR);
  const codes = { initiator: tradeDepositCode(), counterparty: tradeDepositCode() };

  await db.$transaction(async (tx) => {
    const moved = await tx.trade.updateMany({
      where: { id: trade.id, revision: trade.revision, turn: side, status: { in: [...OPEN_TRADE_STATUSES] }, expiresAt: { gt: now } },
      data: {
        status: "AWAITING_DEPOSITS",
        acceptedAt: now,
        depositDueAt,
        feeCents: fee,
        initiatorDepositCode: codes.initiator,
        counterpartyDepositCode: codes.counterparty,
      },
    });
    if (moved.count !== 1) throw new DomainError("La propuesta cambió o venció; recarga la página.", 409);
    await lockItems(tx, trade.id, trade.items);

    const flow = cashFlow(trade);
    if (flow) {
      try {
        await postLedgerEntryForUser(tx, flow.payerId, {
          amountCents: -flow.amountCents,
          type: "TRADE_HOLD",
          description: `Efectivo custodiado · intercambio ${trade.code}`,
          tradeId: trade.id,
        });
      } catch (error) {
        if (error instanceof LedgerError && flow.payerId !== user.id) throw new DomainError(`El otro usuario no tiene saldo para el efectivo (${formatMXN(flow.amountCents)}). Pídele que recargue su Wallet.`, 422);
        throw error;
      }
    }
    if (fee > 0) {
      for (const participant of [trade.initiatorId, trade.counterpartyId]) {
        try {
          await postLedgerEntryForUser(tx, participant, { amountCents: -fee, type: "TRADE_FEE", description: `Comisión por intercambio ${trade.code}`, tradeId: trade.id });
        } catch (error) {
          if (error instanceof LedgerError && participant !== user.id) throw new DomainError(`El otro usuario no tiene saldo para la comisión de ${formatMXN(fee)}. Pídele que recargue su Wallet.`, 422);
          throw error;
        }
      }
    }
  });

  const store = trade.store;
  await notifications.notify([
    {
      userId: trade.initiatorId,
      event: "TRADE_ACCEPTED",
      title: "¡Intercambio aceptado!",
      body: `Deposita tu lote en ${store.name} con el código ${codes.initiator} antes de ${TRADE_DEPOSIT_WINDOW_HOURS} h.`,
      href: `/intercambios/${trade.id}`,
      data: { tradeCode: trade.code },
    },
    {
      userId: trade.counterpartyId,
      event: "TRADE_ACCEPTED",
      title: "¡Intercambio aceptado!",
      body: `Deposita tu lote en ${store.name} con el código ${codes.counterparty} antes de ${TRADE_DEPOSIT_WINDOW_HOURS} h.`,
      href: `/intercambios/${trade.id}`,
      data: { tradeCode: trade.code },
    },
  ]);
  return { ok: true as const, message: `Intercambio aceptado. Ambos tienen ${TRADE_DEPOSIT_WINDOW_HOURS} h para depositar en ${store.name}.` };
}

/* ------------------------------ Counter (store staff) ------------------------------ */

const counterInclude = {
  initiator: true,
  counterparty: true,
  store: true,
  items: { include: { listing: { include: { catalog: true } } } },
} satisfies Prisma.TradeInclude;

type CounterTrade = Prisma.TradeGetPayload<{ include: typeof counterInclude }>;

function lotView(trade: CounterTrade, side: TradeSide) {
  return trade.items
    .filter((i) => i.side === side)
    .map((i) => ({
      id: i.id,
      quantity: i.quantity,
      cardName: i.listing.catalog.name,
      setName: i.listing.catalog.setName,
      setCode: i.listing.catalog.setCode,
      collectorNumber: i.listing.catalog.collectorNumber,
      imageUrl: i.listing.catalog.imageUrl,
      game: i.listing.catalog.game,
      condition: i.listing.condition,
      language: i.listing.language,
      finish: i.listing.finish,
    }));
}

export async function tradeCounterLookup(staff: CurrentUser, code: string) {
  const trade = await db.trade.findFirst({
    where: { OR: [{ initiatorDepositCode: code }, { counterpartyDepositCode: code }, { initiatorPickupCode: code }, { counterpartyPickupCode: code }, { code }] },
    include: counterInclude,
  });
  if (!trade) throw new DomainError(`No se encontró ningún intercambio con el código ${code}.`, 404);
  if (staff.role === "STORE_STAFF" && trade.storeId !== staff.storeId) throw new DomainError(`El intercambio ${trade.code} se realiza en ${trade.store.name}, no en esta tienda.`, 422);

  let kind: "DEPOSIT" | "PICKUP" | "OVERVIEW" = "OVERVIEW";
  let side: TradeSide | null = null;
  if (code === trade.initiatorDepositCode) [kind, side] = ["DEPOSIT", "INITIATOR"];
  else if (code === trade.counterpartyDepositCode) [kind, side] = ["DEPOSIT", "COUNTERPARTY"];
  else if (code === trade.initiatorPickupCode) [kind, side] = ["PICKUP", "INITIATOR"];
  else if (code === trade.counterpartyPickupCode) [kind, side] = ["PICKUP", "COUNTERPARTY"];

  const name = (u: { name: string | null; email: string | null }) => u.name ?? u.email ?? "Usuario";
  return {
    kind,
    side,
    trade: {
      id: trade.id,
      code: trade.code,
      status: trade.status,
      storeName: trade.store.name,
      cashDeltaCents: trade.cashDeltaCents,
      depositDueAt: trade.depositDueAt?.toISOString() ?? null,
      failedSide: trade.failedSide,
      releaseReason: trade.releaseReason,
      initiator: {
        name: name(trade.initiator),
        deposited: Boolean(trade.initiatorDepositedAt),
        pickedUp: Boolean(trade.initiatorPickedUpAt),
        lot: lotView(trade, "INITIATOR"),
      },
      counterparty: {
        name: name(trade.counterparty),
        deposited: Boolean(trade.counterpartyDepositedAt),
        pickedUp: Boolean(trade.counterpartyPickedUpAt),
        lot: lotView(trade, "COUNTERPARTY"),
      },
    },
  };
}

async function staffTrade(tx: Tx, staff: CurrentUser, tradeId: string) {
  const trade = await tx.trade.findUnique({ where: { id: tradeId }, include: counterInclude });
  if (!trade) throw new DomainError("Intercambio no encontrado.", 404);
  if (staff.role === "STORE_STAFF" && trade.storeId !== staff.storeId) throw new DomainError("Este intercambio pertenece a otra tienda.", 422);
  return trade;
}

/** Staff validated one lot. When both lots are in custody, pickup codes are issued to both parties. */
export async function confirmTradeDeposit(staff: CurrentUser, tradeId: string, side: TradeSide) {
  const settings = await getSettings();
  const outbox: NotificationInput[] = [];
  const message = await db.$transaction(async (tx) => {
    const trade = await staffTrade(tx, staff, tradeId);
    if (trade.status !== "AWAITING_DEPOSITS") throw new DomainError("Este intercambio ya no espera depósitos.", 409);
    const now = new Date();
    const field = side === "INITIATOR" ? "initiatorDepositedAt" : "counterpartyDepositedAt";
    const validator = side === "INITIATOR" ? "initiatorValidatedById" : "counterpartyValidatedById";
    const marked = await tx.trade.updateMany({ where: { id: trade.id, status: "AWAITING_DEPOSITS", [field]: null }, data: { [field]: now, [validator]: staff.id } });
    if (marked.count !== 1) throw new DomainError("Este lote ya fue recibido.", 409);

    const depositorId = side === "INITIATOR" ? trade.initiatorId : trade.counterpartyId;
    const otherId = side === "INITIATOR" ? trade.counterpartyId : trade.initiatorId;
    const otherDeposited = side === "INITIATOR" ? trade.counterpartyDepositedAt : trade.initiatorDepositedAt;
    if (!otherDeposited) {
      outbox.push(
        { userId: depositorId, event: "TRADE_DEPOSITED", title: "Lote recibido en tienda", body: `${trade.store.name} validó tu lote del intercambio ${trade.code}. Esperamos el lote de la otra parte.`, href: `/intercambios/${trade.id}` },
        { userId: otherId, event: "TRADE_DEPOSITED", title: "La otra parte ya depositó", body: `Tu contraparte ya dejó su lote en ${trade.store.name}. Deposita el tuyo para completar el intercambio ${trade.code}.`, href: `/intercambios/${trade.id}` },
      );
      return `Lote de ${side === "INITIATOR" ? "iniciador" : "contraparte"} recibido. Falta el otro lote.`;
    }

    const ready = await tx.trade.updateMany({
      where: { id: trade.id, status: "AWAITING_DEPOSITS", initiatorDepositedAt: { not: null }, counterpartyDepositedAt: { not: null } },
      data: {
        status: "READY_FOR_SWAP",
        readyAt: now,
        pickupDueAt: new Date(now.getTime() + settings.pickupWindowHours * HOUR),
        initiatorPickupCode: tradePickupCode(),
        counterpartyPickupCode: tradePickupCode(),
        initiatorPickupPin: randomPin(),
        counterpartyPickupPin: randomPin(),
      },
    });
    if (ready.count !== 1) throw new DomainError("El intercambio cambió de estado; vuelve a escanear.", 409);
    for (const uid of [trade.initiatorId, trade.counterpartyId]) {
      outbox.push({ userId: uid, event: "TRADE_READY", title: "¡Intercambio listo para recoger!", body: `Ambos lotes están validados en ${trade.store.name}. Lleva tu QR de retiro y tu PIN.`, href: `/intercambios/${trade.id}`, data: { tradeCode: trade.code } });
    }
    return "Ambos lotes validados. El intercambio está listo: se activaron los códigos de retiro.";
  });
  await notifications.notify(outbox);
  return { ok: true as const, message };
}

export async function rejectTradeDeposit(staff: CurrentUser, tradeId: string, side: TradeSide, reason: string) {
  const trade = await db.$transaction((tx) => staffTrade(tx, staff, tradeId));
  if (trade.status !== "AWAITING_DEPOSITS") throw new DomainError("Este intercambio no espera depósitos.", 409);
  const why = reason.trim().slice(0, 200) || "El lote no coincide con lo acordado.";
  await notifications.notify([
    {
      userId: side === "INITIATOR" ? trade.initiatorId : trade.counterpartyId,
      event: "TRADE_DEPOSIT_REJECTED",
      title: "La tienda no aceptó tu lote",
      body: `${trade.store.name}: ${why} Trae el lote correcto antes de que venza la ventana de depósito.`,
      href: `/intercambios/${trade.id}`,
    },
  ]);
  return { ok: true as const, message: "Se avisó al usuario. Devuélvele sus cartas." };
}

function tradeXp(trade: { id: string; initiatorId: string; counterpartyId: string }): AwardXpInput[] {
  return [trade.initiatorId, trade.counterpartyId].map((userId) => ({ userId, event: "TRADE_COMPLETED" as const, tradeId: trade.id }));
}

async function settleTrade(tx: Tx, trade: CounterTrade, reason: "PICKUP_PIN" | "AUTO_EXPIRY") {
  const closed = await tx.trade.updateMany({ where: { id: trade.id, status: "READY_FOR_SWAP" }, data: { status: "COMPLETED", completedAt: new Date(), releaseReason: reason } });
  if (closed.count !== 1) throw new DomainError("Este intercambio ya fue cerrado.", 409);
  const flow = cashFlow(trade);
  if (flow) {
    await postLedgerEntryForUser(tx, flow.payeeId, {
      amountCents: flow.amountCents,
      type: "TRADE_PAYOUT",
      description: `Efectivo recibido · intercambio ${trade.code}`,
      tradeId: trade.id,
    });
  }
  await finalizeItems(tx, trade.id, trade.items);
  await rewardReputation(tx, trade.initiatorId);
  await rewardReputation(tx, trade.counterpartyId);
  return flow;
}

/**
 * The party collecting at the counter. In READY_FOR_SWAP/COMPLETED they take the other side's lot;
 * in FAILED the compliant party takes their own lot back.
 */
export async function confirmTradePickup(staff: CurrentUser, tradeId: string, side: TradeSide, pin: string) {
  const outbox: NotificationInput[] = [];
  const xp: AwardXpInput[] = [];
  const message = await db.$transaction(async (tx) => {
    const trade = await staffTrade(tx, staff, tradeId);
    const pickedField = side === "INITIATOR" ? "initiatorPickedUpAt" : "counterpartyPickedUpAt";
    const expectedPin = side === "INITIATOR" ? trade.initiatorPickupPin : trade.counterpartyPickupPin;
    if (trade[pickedField]) throw new DomainError("Este lote ya fue entregado.", 409);
    if (!expectedPin) throw new DomainError("Este usuario no tiene un retiro activo en este intercambio.", 409);
    if (expectedPin !== pin.trim()) throw new DomainError("PIN incorrecto. Pide al usuario su PIN de 4 dígitos.", 422);
    const now = new Date();

    if (trade.status === "FAILED") {
      const own = trade.items.filter((i) => i.side === side);
      const marked = await tx.trade.updateMany({ where: { id: trade.id, status: "FAILED", [pickedField]: null }, data: { [pickedField]: now } });
      if (marked.count !== 1) throw new DomainError("Este lote ya fue entregado.", 409);
      await unlockItems(tx, trade.id, own);
      return "Lote devuelto a su dueño. Sus publicaciones volvieron a estar activas.";
    }
    if (trade.status !== "READY_FOR_SWAP" && trade.status !== "COMPLETED") throw new DomainError("Aún no se activan los retiros de este intercambio.", 409);

    const marked = await tx.trade.updateMany({ where: { id: trade.id, status: { in: ["READY_FOR_SWAP", "COMPLETED"] }, [pickedField]: null }, data: { [pickedField]: now } });
    if (marked.count !== 1) throw new DomainError("Este lote ya fue entregado.", 409);
    const otherPicked = side === "INITIATOR" ? trade.counterpartyPickedUpAt : trade.initiatorPickedUpAt;
    if (trade.status === "READY_FOR_SWAP" && otherPicked) {
      const flow = await settleTrade(tx, trade, "PICKUP_PIN");
      xp.push(...tradeXp(trade));
      for (const uid of [trade.initiatorId, trade.counterpartyId]) {
        outbox.push({
          userId: uid,
          event: "TRADE_COMPLETED",
          title: "Intercambio completado",
          body: flow && flow.payeeId === uid ? `Ambos recogieron sus cartas. Recibiste ${formatMXN(flow.amountCents)} de efectivo custodiado.` : `Ambos recogieron sus cartas del intercambio ${trade.code}.`,
          href: `/intercambios/${trade.id}`,
        });
      }
      return `Lote entregado. Intercambio ${trade.code} completado${flow ? `; se liberaron ${formatMXN(flow.amountCents)}` : ""}.`;
    }
    return "Lote entregado. Falta que la otra parte recoja el suyo.";
  });
  await notifications.notify(outbox);
  await grantXp(xp);
  return { ok: true as const, message };
}

/* ------------------------------ Cron ------------------------------ */

async function failTrade(trade: CounterTrade, now: Date, settings: Settings) {
  const initiatorOk = Boolean(trade.initiatorDepositedAt);
  const counterpartyOk = Boolean(trade.counterpartyDepositedAt);
  const failedSide: TradeSide | null = initiatorOk ? "COUNTERPARTY" : counterpartyOk ? "INITIATOR" : null;
  const outbox: NotificationInput[] = [];

  await db.$transaction(async (tx) => {
    const done = await tx.trade.updateMany({
      where: { id: trade.id, status: "AWAITING_DEPOSITS" },
      data: {
        status: "FAILED",
        failedSide,
        closedReason: failedSide ? `La ${failedSide === "INITIATOR" ? "parte iniciadora" : "contraparte"} no depositó a tiempo` : "Ninguna parte depositó a tiempo",
        pickupDueAt: new Date(now.getTime() + settings.pickupWindowHours * HOUR),
        ...(initiatorOk ? { initiatorPickupCode: tradePickupCode(), initiatorPickupPin: randomPin() } : {}),
        ...(counterpartyOk ? { counterpartyPickupCode: tradePickupCode(), counterpartyPickupPin: randomPin() } : {}),
      },
    });
    if (done.count !== 1) throw new DomainError("estado cambiado", 409);

    const flow = cashFlow(trade);
    if (flow) {
      await postLedgerEntryForUser(tx, flow.payerId, { amountCents: flow.amountCents, type: "TRADE_REFUND", description: `Reembolso de efectivo custodiado · ${trade.code}`, tradeId: trade.id });
    }
    for (const [ok, uid] of [
      [initiatorOk, trade.initiatorId],
      [counterpartyOk, trade.counterpartyId],
    ] as const) {
      if (ok && trade.feeCents > 0) {
        await postLedgerEntryForUser(tx, uid, { amountCents: trade.feeCents, type: "TRADE_REFUND", description: `Reembolso de comisión · ${trade.code} (la otra parte no depositó)`, tradeId: trade.id });
      }
      if (!ok) await penalizeNoShow(tx, uid, TRADE_NO_SHOW_PENALTY);
    }
    await unlockItems(tx, trade.id, trade.items.filter((i) => (i.side === "INITIATOR" ? !initiatorOk : !counterpartyOk)));
  });

  for (const [ok, uid] of [
    [initiatorOk, trade.initiatorId],
    [counterpartyOk, trade.counterpartyId],
  ] as const) {
    outbox.push({
      userId: uid,
      event: "TRADE_FAILED",
      title: ok ? "El intercambio no se completó" : "Perdiste la ventana de depósito",
      body: ok
        ? `La otra parte no depositó en ${TRADE_DEPOSIT_WINDOW_HOURS} h. Recupera tu lote en ${trade.store.name} con tu QR de retiro; se reembolsó tu comisión${cashFlow(trade)?.payerId === uid ? " y tu efectivo" : ""}.`
        : `No depositaste tu lote del intercambio ${trade.code} a tiempo. Perdiste la comisión y tu reputación bajó ${TRADE_NO_SHOW_PENALTY} puntos.`,
      href: `/intercambios/${trade.id}`,
    });
  }
  return outbox;
}

export async function processTrades(now = new Date()) {
  const outbox: NotificationInput[] = [];
  const settings = await getSettings();
  const summary = { expired: [] as string[], failed: [] as string[], autoCompleted: [] as string[], errors: [] as string[] };

  const stale = await db.trade.findMany({ where: { status: { in: [...OPEN_TRADE_STATUSES] }, expiresAt: { lte: now } } });
  for (const t of stale) {
    const done = await db.trade.updateMany({ where: { id: t.id, status: { in: [...OPEN_TRADE_STATUSES] }, expiresAt: { lte: now } }, data: { status: "EXPIRED", closedReason: "Sin respuesta en 24 h" } });
    if (done.count !== 1) continue;
    summary.expired.push(t.code);
    for (const uid of [t.initiatorId, t.counterpartyId]) {
      outbox.push({ userId: uid, event: "TRADE_EXPIRED", title: "Propuesta de intercambio vencida", body: `El intercambio ${t.code} venció sin respuesta.`, href: `/intercambios/${t.id}` });
    }
  }

  const missed = await db.trade.findMany({ where: { status: "AWAITING_DEPOSITS", depositDueAt: { lte: now } }, include: counterInclude });
  for (const t of missed) {
    try {
      outbox.push(...(await failTrade(t, now, settings)));
      summary.failed.push(t.code);
    } catch (error) {
      if (!(error instanceof DomainError && error.status === 409)) summary.errors.push(`${t.code}: ${error instanceof Error ? error.message : "error"}`);
    }
  }

  const uncollected = await db.trade.findMany({ where: { status: "READY_FOR_SWAP", pickupDueAt: { lte: now } }, include: counterInclude });
  for (const t of uncollected) {
    try {
      const flow = await db.$transaction((tx) => settleTrade(tx, t, "AUTO_EXPIRY"));
      summary.autoCompleted.push(t.code);
      await grantXp(tradeXp(t));
      for (const uid of [t.initiatorId, t.counterpartyId]) {
        outbox.push({
          userId: uid,
          event: "TRADE_COMPLETED",
          title: "Intercambio cerrado por vencimiento",
          body: `La ventana de recolección de ${t.code} terminó${flow && flow.payeeId === uid ? ` y recibiste ${formatMXN(flow.amountCents)}` : ""}. Si no has recogido tu lote, aún puedes hacerlo con tu PIN.`,
          href: `/intercambios/${t.id}`,
        });
      }
    } catch (error) {
      if (!(error instanceof DomainError && error.status === 409)) summary.errors.push(`${t.code}: ${error instanceof Error ? error.message : "error"}`);
    }
  }

  await notifications.notifyNow(outbox);
  return summary;
}

/* ------------------------------ Queries ------------------------------ */

export const tradeDetailInclude = {
  initiator: true,
  counterparty: true,
  store: true,
  items: { include: { listing: { include: { catalog: true } } } },
  revisions: { orderBy: { revision: "desc" } },
} satisfies Prisma.TradeInclude;

export type TradeDetail = Prisma.TradeGetPayload<{ include: typeof tradeDetailInclude }>;

export async function tradeForUser(tradeId: string, userId: string) {
  const trade = await db.trade.findUnique({ where: { id: tradeId }, include: tradeDetailInclude });
  if (!trade || !sideOf(trade, userId)) return null;
  return trade;
}

export async function tradesForUser(userId: string) {
  return db.trade.findMany({
    where: { OR: [{ initiatorId: userId }, { counterpartyId: userId }] },
    include: { initiator: true, counterparty: true, store: true, items: { include: { listing: { include: { catalog: true } } } } },
    orderBy: { updatedAt: "desc" },
    take: 80,
  });
}

/** What the viewer may see of their own side's codes: deposit while awaiting, pickup once active. */
export function viewerCodes(trade: TradeDetail, side: TradeSide) {
  const mine = side === "INITIATOR";
  return {
    depositCode: mine ? trade.initiatorDepositCode : trade.counterpartyDepositCode,
    deposited: Boolean(mine ? trade.initiatorDepositedAt : trade.counterpartyDepositedAt),
    otherDeposited: Boolean(mine ? trade.counterpartyDepositedAt : trade.initiatorDepositedAt),
    pickupCode: mine ? trade.initiatorPickupCode : trade.counterpartyPickupCode,
    pickupPin: mine ? trade.initiatorPickupPin : trade.counterpartyPickupPin,
    pickedUp: Boolean(mine ? trade.initiatorPickedUpAt : trade.counterpartyPickedUpAt),
    otherPickedUp: Boolean(mine ? trade.counterpartyPickedUpAt : trade.initiatorPickedUpAt),
  };
}

/** ACTIVE P2P listings a user can put in a trade, shaped for the builder. */
export async function tradeableListings(userId: string) {
  const listings = await db.listing.findMany({
    where: { sellerId: userId, status: "ACTIVE", officialStoreId: null, quantity: { gt: 0 }, ...unlockedListingWhere(new Date()) },
    include: { catalog: true },
    orderBy: [{ priceCents: "desc" }],
    take: 200,
  });
  return listings.map((l) => ({
    id: l.id,
    name: l.catalog.name,
    setCode: l.catalog.setCode,
    imageUrl: l.catalog.imageUrl,
    game: l.catalog.game,
    condition: l.condition,
    finish: l.finish,
    language: l.language,
    priceCents: l.priceCents,
    available: l.quantity,
    preferredStoreId: l.preferredStoreId,
  }));
}
