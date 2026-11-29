-- CreateTable
CREATE TABLE "system_settings" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT DEFAULT 1,
    "usd_to_mxn_rate" REAL NOT NULL,
    "escrow_fee_bps" INTEGER NOT NULL DEFAULT 600,
    "qr_fee_bps" INTEGER NOT NULL DEFAULT 350,
    "deposit_deadline_hours" INTEGER NOT NULL DEFAULT 72,
    "pickup_window_hours" INTEGER NOT NULL DEFAULT 168,
    "qr_checkout_ttl_minutes" INTEGER NOT NULL DEFAULT 30,
    "min_payout_cents" INTEGER NOT NULL DEFAULT 20000,
    "updated_at" DATETIME NOT NULL,
    "updated_by_id" TEXT
);

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "handle" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "tagline" TEXT NOT NULL,
    "avatar_color" TEXT NOT NULL,
    "phone" TEXT,
    "notify_whatsapp" BOOLEAN NOT NULL DEFAULT false,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "store_id" TEXT,
    CONSTRAINT "users_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "wallets" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "balance_cents" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "wallets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "transactions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "wallet_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "balance_before_cents" INTEGER NOT NULL,
    "amount_cents" INTEGER NOT NULL,
    "balance_after_cents" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "order_id" TEXT,
    "qr_checkout_id" TEXT,
    "payout_request_id" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "transactions_wallet_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "wallets" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "transactions_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "transactions_qr_checkout_id_fkey" FOREIGN KEY ("qr_checkout_id") REFERENCES "qr_checkouts" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "transactions_payout_request_id_fkey" FOREIGN KEY ("payout_request_id") REFERENCES "payout_requests" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "payout_requests" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "wallet_id" TEXT NOT NULL,
    "amount_cents" INTEGER NOT NULL,
    "clabe" TEXT NOT NULL,
    "bank_name" TEXT NOT NULL,
    "account_holder" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "spei_reference" TEXT,
    "rejection_reason" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" DATETIME,
    CONSTRAINT "payout_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "payout_requests_wallet_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "wallets" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "stores" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "zone" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "hours" TEXT NOT NULL,
    "accent" TEXT NOT NULL
);

-- CreateTable
CREATE TABLE "cards_catalog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "game" TEXT NOT NULL,
    "external_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "set_code" TEXT NOT NULL,
    "set_name" TEXT NOT NULL,
    "collector_number" TEXT NOT NULL,
    "rarity" TEXT NOT NULL,
    "image_url" TEXT NOT NULL,
    "ref_price_usd_cents" INTEGER,
    "ref_price_foil_usd_cents" INTEGER,
    "metadata" JSONB NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "listings" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "seller_id" TEXT NOT NULL,
    "catalog_id" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "condition" TEXT NOT NULL,
    "finish" TEXT NOT NULL,
    "pricing_mode" TEXT NOT NULL DEFAULT 'FIXED_MXN',
    "index_pct" INTEGER NOT NULL DEFAULT 100,
    "price_cents" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "notes" TEXT,
    "preferred_store_id" TEXT NOT NULL,
    "locked_by_checkout_id" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "listings_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "listings_catalog_id_fkey" FOREIGN KEY ("catalog_id") REFERENCES "cards_catalog" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "listings_preferred_store_id_fkey" FOREIGN KEY ("preferred_store_id") REFERENCES "stores" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "listings_locked_by_checkout_id_fkey" FOREIGN KEY ("locked_by_checkout_id") REFERENCES "qr_checkouts" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "orders" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'ONLINE',
    "listing_id" TEXT NOT NULL,
    "buyer_id" TEXT NOT NULL,
    "seller_id" TEXT NOT NULL,
    "store_id" TEXT,
    "qr_checkout_id" TEXT,
    "amount_cents" INTEGER NOT NULL,
    "fee_rate_bps" INTEGER NOT NULL,
    "fee_cents" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "release_reason" TEXT,
    "cancel_reason" TEXT,
    "deposit_code" TEXT,
    "pickup_code" TEXT,
    "pickup_pin" TEXT,
    "deposit_due_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deposited_at" DATETIME,
    "completed_at" DATETIME,
    "picked_up_at" DATETIME,
    CONSTRAINT "orders_listing_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "listings" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "orders_buyer_id_fkey" FOREIGN KEY ("buyer_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "orders_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "orders_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "orders_qr_checkout_id_fkey" FOREIGN KEY ("qr_checkout_id") REFERENCES "qr_checkouts" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "qr_checkouts" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "seller_id" TEXT NOT NULL,
    "buyer_id" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "subtotal_cents" INTEGER NOT NULL,
    "fee_rate_bps" INTEGER NOT NULL,
    "fee_cents" INTEGER NOT NULL,
    "expires_at" DATETIME NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paid_at" DATETIME,
    CONSTRAINT "qr_checkouts_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "qr_checkouts_buyer_id_fkey" FOREIGN KEY ("buyer_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "qr_checkout_items" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "qr_checkout_id" TEXT NOT NULL,
    "listing_id" TEXT NOT NULL,
    "price_cents" INTEGER NOT NULL,
    CONSTRAINT "qr_checkout_items_qr_checkout_id_fkey" FOREIGN KEY ("qr_checkout_id") REFERENCES "qr_checkouts" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "qr_checkout_items_listing_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "listings" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "href" TEXT,
    "data" JSONB,
    "deliveries" JSONB NOT NULL,
    "read_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "cron_runs" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "job" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "started_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" DATETIME,
    "summary" JSONB,
    "error" TEXT
);

-- CreateIndex
CREATE UNIQUE INDEX "users_handle_key" ON "users"("handle");

-- CreateIndex
CREATE UNIQUE INDEX "wallets_user_id_key" ON "wallets"("user_id");

-- CreateIndex
CREATE INDEX "transactions_wallet_id_created_at_idx" ON "transactions"("wallet_id", "created_at");

-- CreateIndex
CREATE INDEX "payout_requests_status_idx" ON "payout_requests"("status");

-- CreateIndex
CREATE UNIQUE INDEX "stores_slug_key" ON "stores"("slug");

-- CreateIndex
CREATE INDEX "cards_catalog_game_name_idx" ON "cards_catalog"("game", "name");

-- CreateIndex
CREATE UNIQUE INDEX "cards_catalog_game_external_id_key" ON "cards_catalog"("game", "external_id");

-- CreateIndex
CREATE INDEX "listings_status_created_at_idx" ON "listings"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "orders_code_key" ON "orders"("code");

-- CreateIndex
CREATE UNIQUE INDEX "orders_deposit_code_key" ON "orders"("deposit_code");

-- CreateIndex
CREATE UNIQUE INDEX "orders_pickup_code_key" ON "orders"("pickup_code");

-- CreateIndex
CREATE INDEX "orders_status_idx" ON "orders"("status");

-- CreateIndex
CREATE UNIQUE INDEX "qr_checkouts_code_key" ON "qr_checkouts"("code");

-- CreateIndex
CREATE INDEX "qr_checkouts_status_expires_at_idx" ON "qr_checkouts"("status", "expires_at");

-- CreateIndex
CREATE INDEX "notifications_user_id_read_at_idx" ON "notifications"("user_id", "read_at");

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
