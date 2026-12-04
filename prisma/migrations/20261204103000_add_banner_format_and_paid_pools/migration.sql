-- CreateEnum (idempotent in case local preview already created BannerFormat)
DO $$
BEGIN
  CREATE TYPE "BannerFormat" AS ENUM ('STANDARD', 'CE_POOL_INFO', 'LUCKY_BAG', 'DESTINY_ORDER');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- AlterTable
ALTER TABLE "Banner"
  ADD COLUMN IF NOT EXISTS "format" "BannerFormat" NOT NULL DEFAULT 'STANDARD',
  ADD COLUMN IF NOT EXISTS "paidSqCost" INTEGER,
  ADD COLUMN IF NOT EXISTS "siblingGroupKey" TEXT;

-- AlterTable
ALTER TABLE "SummonLineup"
  ADD COLUMN IF NOT EXISTS "groupTag" TEXT,
  ADD COLUMN IF NOT EXISTS "slotIndex" INTEGER,
  ADD COLUMN IF NOT EXISTS "sortOrder" INTEGER NOT NULL DEFAULT 0;
