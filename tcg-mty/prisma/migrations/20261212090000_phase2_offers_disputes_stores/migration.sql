-- Safety guard: the legacy "offers" table was never written to by Phase 0/1 code. Abort instead of dropping data.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "offers") THEN
    RAISE EXCEPTION 'Phase 2 migration aborted: "offers" contains rows; migrate them manually first.';
  END IF;
END $$;

-- CreateEnum
CREATE TYPE "OfferActor" AS ENUM ('BUYER', 'SELLER');

-- CreateEnum
CREATE TYPE "DisputeResolution" AS ENUM ('RELEASE_SELLER', 'REFUND_BUYER', 'PARTIAL_REFUND', 'NO_ACTION');

-- AlterEnum
ALTER TYPE "OfferStatus" ADD VALUE 'COUNTERED';

-- AlterEnum
ALTER TYPE "OrderStatus" ADD VALUE 'DISPUTED';

-- DropForeignKey
ALTER TABLE "offers" DROP CONSTRAINT "offers_listing_id_fkey";

-- DropIndex
DROP INDEX "offers_listing_id_status_idx";

-- AlterTable
ALTER TABLE "checkout_items" ADD COLUMN     "line_total_cents" INTEGER;

-- AlterTable
ALTER TABLE "disputes" ADD COLUMN     "amount_cents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "evidence_urls" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "qr_checkout_id" TEXT,
ADD COLUMN     "refund_cents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "resolution_type" "DisputeResolution",
ADD COLUMN     "resolved_by_id" TEXT;

-- AlterTable
ALTER TABLE "listings" ADD COLUMN     "official_store_id" TEXT;

-- AlterTable
ALTER TABLE "offers" DROP COLUMN "amount_cents",
DROP COLUMN "listing_id",
DROP COLUMN "quantity",
ADD COLUMN     "checkout_id" TEXT,
ADD COLUMN     "list_total_cents" INTEGER NOT NULL,
ADD COLUMN     "offered_amount_cents" INTEGER NOT NULL,
ADD COLUMN     "seller_id" TEXT NOT NULL,
ADD COLUMN     "turn" "OfferActor" NOT NULL DEFAULT 'SELLER',
ADD COLUMN     "updated_at" TIMESTAMP(3) NOT NULL;

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "refunded_cents" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "stores" ADD COLUMN     "account_user_id" TEXT;

-- CreateTable
CREATE TABLE "offer_items" (
    "id" TEXT NOT NULL,
    "offer_id" TEXT NOT NULL,
    "listing_id" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "list_unit_price_cents" INTEGER NOT NULL,

    CONSTRAINT "offer_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "offer_revisions" (
    "id" TEXT NOT NULL,
    "offer_id" TEXT NOT NULL,
    "actor" "OfferActor" NOT NULL,
    "amount_cents" INTEGER NOT NULL,
    "message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "offer_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "listings_official_store_id_idx" ON "listings"("official_store_id");

-- CreateIndex
CREATE UNIQUE INDEX "offers_checkout_id_key" ON "offers"("checkout_id");

-- CreateIndex
CREATE INDEX "offers_buyer_id_status_idx" ON "offers"("buyer_id", "status");

-- CreateIndex
CREATE INDEX "offers_seller_id_status_idx" ON "offers"("seller_id", "status");

-- CreateIndex
CREATE INDEX "offers_status_expires_at_idx" ON "offers"("status", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "stores_account_user_id_key" ON "stores"("account_user_id");

-- AddForeignKey
ALTER TABLE "stores" ADD CONSTRAINT "stores_account_user_id_fkey" FOREIGN KEY ("account_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "listings" ADD CONSTRAINT "listings_official_store_id_fkey" FOREIGN KEY ("official_store_id") REFERENCES "stores"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offers" ADD CONSTRAINT "offers_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offers" ADD CONSTRAINT "offers_checkout_id_fkey" FOREIGN KEY ("checkout_id") REFERENCES "checkouts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offer_items" ADD CONSTRAINT "offer_items_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "offers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offer_items" ADD CONSTRAINT "offer_items_listing_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "listings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offer_revisions" ADD CONSTRAINT "offer_revisions_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "offers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_qr_checkout_id_fkey" FOREIGN KEY ("qr_checkout_id") REFERENCES "qr_checkouts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

