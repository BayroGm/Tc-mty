-- Guard: the Phase 0 placeholder tables are rebuilt with required columns.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "bounties") OR EXISTS (SELECT 1 FROM "trades") THEN
    RAISE EXCEPTION 'bounties/trades contienen datos de la versión anterior; migra o vacía esas tablas antes de aplicar la Fase 4.';
  END IF;
END $$;

-- CreateEnum
CREATE TYPE "TradeSide" AS ENUM ('INITIATOR', 'COUNTERPARTY');

-- AlterEnum
BEGIN;
CREATE TYPE "BountyStatus_new" AS ENUM ('OPEN', 'CLAIMED', 'READY_FOR_PICKUP', 'COMPLETED', 'CANCELLED', 'EXPIRED');
ALTER TABLE "public"."bounties" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "bounties" ALTER COLUMN "status" TYPE "BountyStatus_new" USING ("status"::text::"BountyStatus_new");
ALTER TYPE "BountyStatus" RENAME TO "BountyStatus_old";
ALTER TYPE "BountyStatus_new" RENAME TO "BountyStatus";
DROP TYPE "public"."BountyStatus_old";
ALTER TABLE "bounties" ALTER COLUMN "status" SET DEFAULT 'OPEN';
COMMIT;

-- AlterEnum
ALTER TYPE "ListingStatus" ADD VALUE 'LOCKED';

-- AlterEnum
BEGIN;
CREATE TYPE "TradeStatus_new" AS ENUM ('PROPOSED', 'COUNTERED', 'REJECTED', 'CANCELLED', 'EXPIRED', 'AWAITING_DEPOSITS', 'READY_FOR_SWAP', 'COMPLETED', 'FAILED');
ALTER TABLE "public"."trades" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "trades" ALTER COLUMN "status" TYPE "TradeStatus_new" USING ("status"::text::"TradeStatus_new");
ALTER TYPE "TradeStatus" RENAME TO "TradeStatus_old";
ALTER TYPE "TradeStatus_new" RENAME TO "TradeStatus";
DROP TYPE "public"."TradeStatus_old";
ALTER TABLE "trades" ALTER COLUMN "status" SET DEFAULT 'PROPOSED';
COMMIT;

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TxType" ADD VALUE 'BOUNTY_HOLD';
ALTER TYPE "TxType" ADD VALUE 'BOUNTY_REFUND';
ALTER TYPE "TxType" ADD VALUE 'TRADE_HOLD';
ALTER TYPE "TxType" ADD VALUE 'TRADE_REFUND';
ALTER TYPE "TxType" ADD VALUE 'TRADE_PAYOUT';
ALTER TYPE "TxType" ADD VALUE 'TRADE_FEE';

-- DropForeignKey
ALTER TABLE "bounties" DROP CONSTRAINT "bounties_fulfilled_listing_id_fkey";

-- DropForeignKey
ALTER TABLE "trades" DROP CONSTRAINT "trades_proposer_id_fkey";

-- DropForeignKey
ALTER TABLE "trades" DROP CONSTRAINT "trades_recipient_id_fkey";

-- DropForeignKey
ALTER TABLE "trades" DROP CONSTRAINT "trades_store_id_fkey";

-- DropIndex
DROP INDEX "bounties_status_catalog_id_idx";

-- DropIndex
DROP INDEX "trades_recipient_id_status_idx";

-- AlterTable
ALTER TABLE "bounties" DROP COLUMN "fulfilled_listing_id",
DROP COLUMN "max_price_cents",
ADD COLUMN     "cancel_reason" TEXT,
ADD COLUMN     "claimed_at" TIMESTAMP(3),
ADD COLUMN     "code" TEXT NOT NULL,
ADD COLUMN     "completed_at" TIMESTAMP(3),
ADD COLUMN     "delivered_condition" "Condition",
ADD COLUMN     "delivered_finish" "Finish",
ADD COLUMN     "delivered_language" "Language",
ADD COLUMN     "deposit_code" TEXT,
ADD COLUMN     "deposit_due_at" TIMESTAMP(3),
ADD COLUMN     "deposited_at" TIMESTAMP(3),
ADD COLUMN     "fee_cents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "hunter_id" TEXT,
ADD COLUMN     "missed_claims" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "note" TEXT,
ADD COLUMN     "picked_up_at" TIMESTAMP(3),
ADD COLUMN     "pickup_code" TEXT,
ADD COLUMN     "pickup_due_at" TIMESTAMP(3),
ADD COLUMN     "pickup_pin" TEXT,
ADD COLUMN     "release_reason" "ReleaseReason",
ADD COLUMN     "reward_cents" INTEGER NOT NULL,
ADD COLUMN     "store_id" TEXT NOT NULL,
ADD COLUMN     "tax_withheld_cents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "updated_at" TIMESTAMP(3) NOT NULL,
ADD COLUMN     "validated_by_id" TEXT;

-- AlterTable
ALTER TABLE "listings" ADD COLUMN     "locked_by_trade_id" TEXT;

-- AlterTable
ALTER TABLE "system_settings" ADD COLUMN     "trade_fee_cents" INTEGER NOT NULL DEFAULT 2500;

-- AlterTable
ALTER TABLE "trades" DROP COLUMN "proposer_cash_cents",
DROP COLUMN "proposer_id",
DROP COLUMN "proposer_listing_ids",
DROP COLUMN "recipient_cash_cents",
DROP COLUMN "recipient_id",
DROP COLUMN "recipient_listing_ids",
ADD COLUMN     "accepted_at" TIMESTAMP(3),
ADD COLUMN     "cash_delta_cents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "closed_reason" TEXT,
ADD COLUMN     "code" TEXT NOT NULL,
ADD COLUMN     "completed_at" TIMESTAMP(3),
ADD COLUMN     "counterparty_deposit_code" TEXT,
ADD COLUMN     "counterparty_deposited_at" TIMESTAMP(3),
ADD COLUMN     "counterparty_id" TEXT NOT NULL,
ADD COLUMN     "counterparty_picked_up_at" TIMESTAMP(3),
ADD COLUMN     "counterparty_pickup_code" TEXT,
ADD COLUMN     "counterparty_pickup_pin" TEXT,
ADD COLUMN     "counterparty_validated_by_id" TEXT,
ADD COLUMN     "deposit_due_at" TIMESTAMP(3),
ADD COLUMN     "expires_at" TIMESTAMP(3) NOT NULL,
ADD COLUMN     "failed_side" "TradeSide",
ADD COLUMN     "fee_cents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "initiator_deposit_code" TEXT,
ADD COLUMN     "initiator_deposited_at" TIMESTAMP(3),
ADD COLUMN     "initiator_id" TEXT NOT NULL,
ADD COLUMN     "initiator_picked_up_at" TIMESTAMP(3),
ADD COLUMN     "initiator_pickup_code" TEXT,
ADD COLUMN     "initiator_pickup_pin" TEXT,
ADD COLUMN     "initiator_validated_by_id" TEXT,
ADD COLUMN     "pickup_due_at" TIMESTAMP(3),
ADD COLUMN     "ready_at" TIMESTAMP(3),
ADD COLUMN     "release_reason" "ReleaseReason",
ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "turn" "TradeSide" NOT NULL DEFAULT 'COUNTERPARTY',
ALTER COLUMN "store_id" SET NOT NULL;

-- AlterTable
ALTER TABLE "transactions" ADD COLUMN     "bounty_id" TEXT,
ADD COLUMN     "trade_id" TEXT;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "no_show_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "reputation" INTEGER NOT NULL DEFAULT 100;

-- CreateTable
CREATE TABLE "trade_items" (
    "id" TEXT NOT NULL,
    "trade_id" TEXT NOT NULL,
    "listing_id" TEXT NOT NULL,
    "side" "TradeSide" NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unit_price_cents" INTEGER NOT NULL,

    CONSTRAINT "trade_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trade_revisions" (
    "id" TEXT NOT NULL,
    "trade_id" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "actor_side" "TradeSide" NOT NULL,
    "cash_delta_cents" INTEGER NOT NULL,
    "items" JSONB NOT NULL,
    "message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trade_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_watches" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "catalog_id" TEXT NOT NULL,
    "any_printing" BOOLEAN NOT NULL DEFAULT false,
    "min_condition" "Condition" NOT NULL DEFAULT 'LP',
    "language" "Language",
    "finish" "Finish",
    "target_price_cents" INTEGER,
    "max_ref_pct" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "last_triggered_at" TIMESTAMP(3),
    "trigger_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "price_watches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_watch_hits" (
    "id" TEXT NOT NULL,
    "watch_id" TEXT NOT NULL,
    "listing_id" TEXT NOT NULL,
    "price_cents" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "price_watch_hits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "trade_items_trade_id_listing_id_key" ON "trade_items"("trade_id", "listing_id");

-- CreateIndex
CREATE UNIQUE INDEX "trade_revisions_trade_id_revision_key" ON "trade_revisions"("trade_id", "revision");

-- CreateIndex
CREATE INDEX "price_watches_catalog_id_active_idx" ON "price_watches"("catalog_id", "active");

-- CreateIndex
CREATE INDEX "price_watches_user_id_active_idx" ON "price_watches"("user_id", "active");

-- CreateIndex
CREATE UNIQUE INDEX "price_watch_hits_watch_id_listing_id_key" ON "price_watch_hits"("watch_id", "listing_id");

-- CreateIndex
CREATE UNIQUE INDEX "bounties_code_key" ON "bounties"("code");

-- CreateIndex
CREATE UNIQUE INDEX "bounties_deposit_code_key" ON "bounties"("deposit_code");

-- CreateIndex
CREATE UNIQUE INDEX "bounties_pickup_code_key" ON "bounties"("pickup_code");

-- CreateIndex
CREATE INDEX "bounties_status_expires_at_idx" ON "bounties"("status", "expires_at");

-- CreateIndex
CREATE INDEX "bounties_status_deposit_due_at_idx" ON "bounties"("status", "deposit_due_at");

-- CreateIndex
CREATE INDEX "bounties_status_pickup_due_at_idx" ON "bounties"("status", "pickup_due_at");

-- CreateIndex
CREATE INDEX "bounties_requester_id_status_idx" ON "bounties"("requester_id", "status");

-- CreateIndex
CREATE INDEX "bounties_hunter_id_status_idx" ON "bounties"("hunter_id", "status");

-- CreateIndex
CREATE INDEX "bounties_catalog_id_status_idx" ON "bounties"("catalog_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "trades_code_key" ON "trades"("code");

-- CreateIndex
CREATE UNIQUE INDEX "trades_initiator_deposit_code_key" ON "trades"("initiator_deposit_code");

-- CreateIndex
CREATE UNIQUE INDEX "trades_counterparty_deposit_code_key" ON "trades"("counterparty_deposit_code");

-- CreateIndex
CREATE UNIQUE INDEX "trades_initiator_pickup_code_key" ON "trades"("initiator_pickup_code");

-- CreateIndex
CREATE UNIQUE INDEX "trades_counterparty_pickup_code_key" ON "trades"("counterparty_pickup_code");

-- CreateIndex
CREATE INDEX "trades_initiator_id_status_idx" ON "trades"("initiator_id", "status");

-- CreateIndex
CREATE INDEX "trades_counterparty_id_status_idx" ON "trades"("counterparty_id", "status");

-- CreateIndex
CREATE INDEX "trades_status_expires_at_idx" ON "trades"("status", "expires_at");

-- CreateIndex
CREATE INDEX "trades_status_deposit_due_at_idx" ON "trades"("status", "deposit_due_at");

-- CreateIndex
CREATE INDEX "trades_status_pickup_due_at_idx" ON "trades"("status", "pickup_due_at");

-- CreateIndex
CREATE INDEX "trades_store_id_status_idx" ON "trades"("store_id", "status");

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_bounty_id_fkey" FOREIGN KEY ("bounty_id") REFERENCES "bounties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_trade_id_fkey" FOREIGN KEY ("trade_id") REFERENCES "trades"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "listings" ADD CONSTRAINT "listings_locked_by_trade_id_fkey" FOREIGN KEY ("locked_by_trade_id") REFERENCES "trades"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bounties" ADD CONSTRAINT "bounties_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bounties" ADD CONSTRAINT "bounties_hunter_id_fkey" FOREIGN KEY ("hunter_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trades" ADD CONSTRAINT "trades_initiator_id_fkey" FOREIGN KEY ("initiator_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trades" ADD CONSTRAINT "trades_counterparty_id_fkey" FOREIGN KEY ("counterparty_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trades" ADD CONSTRAINT "trades_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trade_items" ADD CONSTRAINT "trade_items_trade_id_fkey" FOREIGN KEY ("trade_id") REFERENCES "trades"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trade_items" ADD CONSTRAINT "trade_items_listing_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "listings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trade_revisions" ADD CONSTRAINT "trade_revisions_trade_id_fkey" FOREIGN KEY ("trade_id") REFERENCES "trades"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_watches" ADD CONSTRAINT "price_watches_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_watches" ADD CONSTRAINT "price_watches_catalog_id_fkey" FOREIGN KEY ("catalog_id") REFERENCES "cards_catalog"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_watch_hits" ADD CONSTRAINT "price_watch_hits_watch_id_fkey" FOREIGN KEY ("watch_id") REFERENCES "price_watches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_watch_hits" ADD CONSTRAINT "price_watch_hits_listing_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "listings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

