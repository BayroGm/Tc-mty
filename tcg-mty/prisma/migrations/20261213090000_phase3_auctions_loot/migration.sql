-- Phase 3 rebuilds the placeholder auction/loot tables. They were never written to by the app; refuse to run if they hold data.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "auctions") OR EXISTS (SELECT 1 FROM "bids") OR EXISTS (SELECT 1 FROM "loot_events") OR EXISTS (SELECT 1 FROM "loot_items") THEN
    RAISE EXCEPTION 'Phase 3 migration: auctions/bids/loot tables must be empty before rebuilding them.';
  END IF;
END $$;

-- CreateEnum
CREATE TYPE "BidStatus" AS ENUM ('ACTIVE', 'OUTBID', 'WON', 'CANCELLED');

-- CreateEnum
CREATE TYPE "LootClaimStatus" AS ENUM ('RESERVED', 'PAID', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CheckoutSource" AS ENUM ('CART', 'OFFER', 'AUCTION', 'LOOT');

-- AlterEnum
ALTER TYPE "LootEventStatus" ADD VALUE 'CANCELLED';

-- DropForeignKey
ALTER TABLE "auctions" DROP CONSTRAINT "auctions_listing_id_fkey";

-- DropForeignKey
ALTER TABLE "auctions" DROP CONSTRAINT "auctions_store_id_fkey";

-- DropForeignKey
ALTER TABLE "loot_events" DROP CONSTRAINT "loot_events_store_id_fkey";

-- DropForeignKey
ALTER TABLE "loot_items" DROP CONSTRAINT "loot_items_catalog_id_fkey";

-- DropForeignKey
ALTER TABLE "loot_items" DROP CONSTRAINT "loot_items_claimed_by_id_fkey";

-- DropIndex
DROP INDEX "auctions_listing_id_key";

-- AlterTable
ALTER TABLE "auctions" DROP COLUMN "buy_now_price_cents",
DROP COLUMN "listing_id",
DROP COLUMN "reserve_price_cents",
DROP COLUMN "starting_price_cents",
ADD COLUMN     "bid_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "buyout_price_cents" INTEGER,
ADD COLUMN     "checkout_id" TEXT,
ADD COLUMN     "closed_at" TIMESTAMP(3),
ADD COLUMN     "closed_reason" TEXT,
ADD COLUMN     "created_by_id" TEXT NOT NULL,
ADD COLUMN     "current_bid_cents" INTEGER,
ADD COLUMN     "description" TEXT,
ADD COLUMN     "extensions" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "original_ends_at" TIMESTAMP(3) NOT NULL,
ADD COLUMN     "start_price_cents" INTEGER NOT NULL,
ADD COLUMN     "title" TEXT NOT NULL,
ADD COLUMN     "updated_at" TIMESTAMP(3) NOT NULL,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "winner_id" TEXT,
ADD COLUMN     "won_by_buyout" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "store_id" SET NOT NULL,
ALTER COLUMN "min_increment_cents" DROP DEFAULT,
ALTER COLUMN "status" SET DEFAULT 'LIVE';

-- AlterTable
ALTER TABLE "bids" ADD COLUMN     "extended_end" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "status" "BidStatus" NOT NULL DEFAULT 'ACTIVE';

-- AlterTable
ALTER TABLE "checkouts" ADD COLUMN     "source" "CheckoutSource" NOT NULL DEFAULT 'CART';

-- AlterTable
ALTER TABLE "loot_events" ADD COLUMN     "closed_at" TIMESTAMP(3),
ADD COLUMN     "created_by_id" TEXT NOT NULL,
ADD COLUMN     "early_access_seconds" INTEGER NOT NULL DEFAULT 60,
ADD COLUMN     "image_url" TEXT,
ADD COLUMN     "max_items_per_user" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "published_at" TIMESTAMP(3),
ADD COLUMN     "updated_at" TIMESTAMP(3) NOT NULL,
ALTER COLUMN "store_id" SET NOT NULL;

-- AlterTable
ALTER TABLE "loot_items" DROP COLUMN "claimed_at",
DROP COLUMN "claimed_by_id",
DROP COLUMN "name",
DROP COLUMN "points_cost",
DROP COLUMN "rarity",
ADD COLUMN     "claimed_quantity" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "drop_price_cents" INTEGER NOT NULL,
ADD COLUMN     "listing_id" TEXT NOT NULL,
ADD COLUMN     "returned_at" TIMESTAMP(3),
ADD COLUMN     "sold_quantity" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "sort_order" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "total_quantity" INTEGER NOT NULL,
ALTER COLUMN "catalog_id" SET NOT NULL;

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "pickup_deadline_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "auction_items" (
    "id" TEXT NOT NULL,
    "auction_id" TEXT NOT NULL,
    "listing_id" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "list_unit_price_cents" INTEGER NOT NULL,

    CONSTRAINT "auction_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loot_claims" (
    "id" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "status" "LootClaimStatus" NOT NULL DEFAULT 'RESERVED',
    "price_cents" INTEGER NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "checkout_id" TEXT,
    "paid_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loot_claims_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "auction_items_auction_id_listing_id_key" ON "auction_items"("auction_id", "listing_id");

-- CreateIndex
CREATE UNIQUE INDEX "loot_claims_checkout_id_key" ON "loot_claims"("checkout_id");

-- CreateIndex
CREATE INDEX "loot_claims_event_id_user_id_status_idx" ON "loot_claims"("event_id", "user_id", "status");

-- CreateIndex
CREATE INDEX "loot_claims_status_expires_at_idx" ON "loot_claims"("status", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "auctions_checkout_id_key" ON "auctions"("checkout_id");

-- CreateIndex
CREATE INDEX "auctions_seller_id_status_idx" ON "auctions"("seller_id", "status");

-- CreateIndex
CREATE INDEX "bids_bidder_id_idx" ON "bids"("bidder_id");

-- CreateIndex
CREATE INDEX "loot_events_store_id_status_starts_at_idx" ON "loot_events"("store_id", "status", "starts_at");

-- CreateIndex
CREATE INDEX "loot_events_status_ends_at_idx" ON "loot_events"("status", "ends_at");

-- CreateIndex
CREATE UNIQUE INDEX "loot_items_event_id_listing_id_key" ON "loot_items"("event_id", "listing_id");

-- CreateIndex
CREATE INDEX "orders_status_pickup_deadline_at_idx" ON "orders"("status", "pickup_deadline_at");

-- AddForeignKey
ALTER TABLE "auctions" ADD CONSTRAINT "auctions_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auctions" ADD CONSTRAINT "auctions_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auctions" ADD CONSTRAINT "auctions_winner_id_fkey" FOREIGN KEY ("winner_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auctions" ADD CONSTRAINT "auctions_checkout_id_fkey" FOREIGN KEY ("checkout_id") REFERENCES "checkouts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auction_items" ADD CONSTRAINT "auction_items_auction_id_fkey" FOREIGN KEY ("auction_id") REFERENCES "auctions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auction_items" ADD CONSTRAINT "auction_items_listing_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "listings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loot_events" ADD CONSTRAINT "loot_events_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loot_events" ADD CONSTRAINT "loot_events_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loot_items" ADD CONSTRAINT "loot_items_listing_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "listings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loot_items" ADD CONSTRAINT "loot_items_catalog_id_fkey" FOREIGN KEY ("catalog_id") REFERENCES "cards_catalog"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loot_claims" ADD CONSTRAINT "loot_claims_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "loot_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loot_claims" ADD CONSTRAINT "loot_claims_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "loot_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loot_claims" ADD CONSTRAINT "loot_claims_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loot_claims" ADD CONSTRAINT "loot_claims_checkout_id_fkey" FOREIGN KEY ("checkout_id") REFERENCES "checkouts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

