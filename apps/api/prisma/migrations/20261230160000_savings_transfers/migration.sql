-- Versements vers les livrets : épargne programmée du foyer, comme les assurances vie.
ALTER TABLE "Household" ADD COLUMN "savingsTransfers" JSONB;

-- Reprend les virements saisis avec les soldes, pour les années dont le foyer existe.
UPDATE "Household" h
SET "savingsTransfers" = s."transfers"
FROM "HouseholdSavings" s
WHERE s."userId" = h."userId" AND s."year" = h."year" AND s."transfers" IS NOT NULL;

ALTER TABLE "HouseholdSavings" DROP COLUMN "transfers";
