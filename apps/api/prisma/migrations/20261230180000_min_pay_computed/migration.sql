-- Rémunération minimale : null = calculée d'après le nécessaire du foyer (Budget).
ALTER TABLE "Household" ALTER COLUMN "minPay" DROP NOT NULL;
ALTER TABLE "Household" ALTER COLUMN "minPay" DROP DEFAULT;
-- 0 voulait dire « aucune » faute de mieux : désormais calculée.
UPDATE "Household" SET "minPay" = NULL WHERE "minPay" = 0;
