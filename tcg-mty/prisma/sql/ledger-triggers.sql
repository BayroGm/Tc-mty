-- Ledger integrity (PostgreSQL): transactions are append-only and every row chains from the wallet balance.

CREATE OR REPLACE FUNCTION ledger_block_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'LEDGER_IMMUTABLE: transactions cannot be %', lower(TG_OP);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER transactions_no_update BEFORE UPDATE ON "transactions"
  FOR EACH ROW EXECUTE FUNCTION ledger_block_mutation();

CREATE TRIGGER transactions_no_delete BEFORE DELETE ON "transactions"
  FOR EACH ROW EXECUTE FUNCTION ledger_block_mutation();

CREATE OR REPLACE FUNCTION ledger_check_chain() RETURNS trigger AS $$
DECLARE
  current_balance integer;
BEGIN
  SELECT balance_cents INTO current_balance FROM "wallets" WHERE id = NEW.wallet_id;
  IF NEW.balance_before_cents + NEW.amount_cents <> NEW.balance_after_cents
     OR NEW.balance_before_cents <> current_balance
     OR NEW.balance_after_cents < 0 THEN
    RAISE EXCEPTION 'LEDGER_CHAIN: invalid balance_before/amount/balance_after for wallet %', NEW.wallet_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER transactions_chain_check BEFORE INSERT ON "transactions"
  FOR EACH ROW EXECUTE FUNCTION ledger_check_chain();

CREATE OR REPLACE FUNCTION ledger_wallet_insert_zero() RETURNS trigger AS $$
BEGIN
  IF NEW.balance_cents <> 0 THEN
    RAISE EXCEPTION 'LEDGER_WALLET: wallets must be created with zero balance';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER wallets_insert_zero BEFORE INSERT ON "wallets"
  FOR EACH ROW EXECUTE FUNCTION ledger_wallet_insert_zero();

CREATE OR REPLACE FUNCTION ledger_wallet_matches() RETURNS trigger AS $$
DECLARE
  latest integer;
BEGIN
  SELECT balance_after_cents INTO latest FROM "transactions" WHERE wallet_id = NEW.id ORDER BY seq DESC LIMIT 1;
  IF NEW.balance_cents <> COALESCE(latest, 0) THEN
    RAISE EXCEPTION 'LEDGER_WALLET: wallet balance must match the latest ledger entry';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER wallets_balance_matches_ledger BEFORE UPDATE OF balance_cents ON "wallets"
  FOR EACH ROW EXECUTE FUNCTION ledger_wallet_matches();
