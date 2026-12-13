-- CreateEnum
CREATE TYPE "XpEvent" AS ENUM ('ORDER_COMPLETED', 'SALE_COMPLETED', 'ON_TIME_DEPOSIT', 'TRADE_COMPLETED', 'BOUNTY_HUNTED', 'BOUNTY_FULFILLED', 'LOOT_PICKUP', 'ADMIN_ADJUSTMENT');

-- CreateEnum
CREATE TYPE "BadgeType" AS ENUM ('LOOT_HUNTER', 'VERIFIED_TRADER', 'BOUNTY_SLAYER', 'MTY_LEGEND');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "completed_deals_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "level" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "phone_verified_at" TIMESTAMP(3),
ADD COLUMN     "xp" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "user_xp_logs" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "event" "XpEvent" NOT NULL,
    "points" INTEGER NOT NULL,
    "source_key" TEXT NOT NULL,
    "order_id" TEXT,
    "trade_id" TEXT,
    "bounty_id" TEXT,
    "note" TEXT,
    "xp_after" INTEGER NOT NULL,
    "level_before" INTEGER NOT NULL,
    "level_after" INTEGER NOT NULL,
    "celebrated_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_xp_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_badges" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "badge" "BadgeType" NOT NULL,
    "awarded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "celebrated_at" TIMESTAMP(3),

    CONSTRAINT "user_badges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "phone_verifications" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "code_hash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "consumed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "phone_verifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "user_xp_logs_user_id_created_at_idx" ON "user_xp_logs"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "user_xp_logs_user_id_event_idx" ON "user_xp_logs"("user_id", "event");

-- CreateIndex
CREATE UNIQUE INDEX "user_xp_logs_user_id_source_key_key" ON "user_xp_logs"("user_id", "source_key");

-- CreateIndex
CREATE UNIQUE INDEX "user_badges_user_id_badge_key" ON "user_badges"("user_id", "badge");

-- CreateIndex
CREATE INDEX "phone_verifications_user_id_created_at_idx" ON "phone_verifications"("user_id", "created_at");

-- AddForeignKey
ALTER TABLE "user_xp_logs" ADD CONSTRAINT "user_xp_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_xp_logs" ADD CONSTRAINT "user_xp_logs_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_xp_logs" ADD CONSTRAINT "user_xp_logs_trade_id_fkey" FOREIGN KEY ("trade_id") REFERENCES "trades"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_xp_logs" ADD CONSTRAINT "user_xp_logs_bounty_id_fkey" FOREIGN KEY ("bounty_id") REFERENCES "bounties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_badges" ADD CONSTRAINT "user_badges_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "phone_verifications" ADD CONSTRAINT "phone_verifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

