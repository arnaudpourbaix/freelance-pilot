-- AlterTable
ALTER TABLE "Mission" ADD COLUMN     "paymentDays" INTEGER NOT NULL DEFAULT 30;

-- AlterTable
ALTER TABLE "Household" ADD COLUMN     "openingCash" INTEGER;
