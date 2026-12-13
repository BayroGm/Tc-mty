import type { Prisma } from "@/generated/prisma/client";

type LedgerClient = Prisma.TransactionClient;

export type TxTypeName =
  | "TOP_UP"
  | "PAYMENT_IN"
  | "ESCROW_HOLD"
  | "ESCROW_REFUND"
  | "SALE_PAYOUT"
  | "QR_PURCHASE"
  | "QR_SALE"
  | "PAYOUT_HOLD"
  | "PAYOUT_REVERSAL"
  | "BOUNTY_HOLD"
  | "BOUNTY_REFUND"
  | "TRADE_HOLD"
  | "TRADE_REFUND"
  | "TRADE_PAYOUT"
  | "TRADE_FEE";

export class LedgerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LedgerError";
  }
}

/** Domain error carrying an explicit HTTP status (404 not found, 409 state conflict, 422 business rule). */
export class DomainError extends LedgerError {
  constructor(
    message: string,
    readonly status: 404 | 409 | 422 = 422,
  ) {
    super(message);
    this.name = "DomainError";
  }
}

export type LedgerEntryInput = {
  walletId: string;
  amountCents: number;
  type: TxTypeName;
  description: string;
  orderId?: string;
  qrCheckoutId?: string;
  payoutRequestId?: string;
  checkoutId?: string;
  paymentId?: string;
  bountyId?: string;
  tradeId?: string;
  taxWithheldCents?: number;
  createdAt?: Date;
};

/**
 * Single entry point for moving money. Writes an append-only row with
 * balance_before / amount / balance_after and then moves the wallet to balance_after.
 * Database triggers reject any row or wallet update that breaks the chain.
 */
export async function postLedgerEntry(tx: LedgerClient, input: LedgerEntryInput) {
  if (!Number.isInteger(input.amountCents) || input.amountCents === 0) {
    throw new LedgerError("El monto del movimiento debe ser un entero distinto de cero.");
  }
  await tx.$queryRaw`SELECT id FROM "wallets" WHERE id = ${input.walletId} FOR UPDATE`;
  const wallet = await tx.wallet.findUnique({ where: { id: input.walletId } });
  if (!wallet) throw new LedgerError("Wallet no encontrada.");

  const before = wallet.balanceCents;
  const after = before + input.amountCents;
  if (after < 0) throw new LedgerError("Saldo insuficiente en la Wallet.");

  const entry = await tx.transaction.create({
    data: {
      walletId: wallet.id,
      type: input.type,
      balanceBeforeCents: before,
      amountCents: input.amountCents,
      balanceAfterCents: after,
      description: input.description,
      orderId: input.orderId,
      qrCheckoutId: input.qrCheckoutId,
      payoutRequestId: input.payoutRequestId,
      checkoutId: input.checkoutId,
      paymentId: input.paymentId,
      bountyId: input.bountyId,
      tradeId: input.tradeId,
      taxWithheldCents: input.taxWithheldCents ?? 0,
      createdAt: input.createdAt,
    },
  });

  const moved = await tx.wallet.updateMany({ where: { id: wallet.id, balanceCents: before }, data: { balanceCents: after } });
  if (moved.count !== 1) throw new LedgerError("La Wallet cambió durante la operación. Intenta de nuevo.");

  return entry;
}

export async function postLedgerEntryForUser(tx: LedgerClient, userId: string, input: Omit<LedgerEntryInput, "walletId">) {
  const wallet = await tx.wallet.findUnique({ where: { userId } });
  if (!wallet) throw new LedgerError("El usuario no tiene Wallet.");
  return postLedgerEntry(tx, { ...input, walletId: wallet.id });
}
