-- Ledger integrity: transactions are append-only.
CREATE TRIGGER "transactions_no_update" BEFORE UPDATE ON "transactions"
BEGIN
  SELECT RAISE(ABORT, 'LEDGER_IMMUTABLE: transactions cannot be updated');
END;

CREATE TRIGGER "transactions_no_delete" BEFORE DELETE ON "transactions"
BEGIN
  SELECT RAISE(ABORT, 'LEDGER_IMMUTABLE: transactions cannot be deleted');
END;

-- Every ledger row must chain from the wallet's current balance.
CREATE TRIGGER "transactions_chain_check" BEFORE INSERT ON "transactions"
WHEN NEW."balance_before_cents" + NEW."amount_cents" <> NEW."balance_after_cents"
  OR NEW."balance_before_cents" <> (SELECT "balance_cents" FROM "wallets" WHERE "id" = NEW."wallet_id")
  OR NEW."balance_after_cents" < 0
BEGIN
  SELECT RAISE(ABORT, 'LEDGER_CHAIN: invalid balance_before/amount/balance_after');
END;

-- Wallets start at zero and can only move to the balance_after of their latest ledger row.
CREATE TRIGGER "wallets_insert_zero" BEFORE INSERT ON "wallets"
WHEN NEW."balance_cents" <> 0
BEGIN
  SELECT RAISE(ABORT, 'LEDGER_WALLET: wallets must be created with zero balance');
END;

CREATE TRIGGER "wallets_balance_matches_ledger" BEFORE UPDATE OF "balance_cents" ON "wallets"
WHEN NEW."balance_cents" <> COALESCE(
  (SELECT "balance_after_cents" FROM "transactions" WHERE "wallet_id" = NEW."id" ORDER BY "rowid" DESC LIMIT 1),
  0
)
BEGIN
  SELECT RAISE(ABORT, 'LEDGER_WALLET: wallet balance must match the latest ledger entry');
END;
