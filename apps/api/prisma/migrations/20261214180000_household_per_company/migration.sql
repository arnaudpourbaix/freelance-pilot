-- PER pro payé par l'EURL, à part du PER personnel : les années où « payé par l'EURL »
-- était coché, le montant passe du PER personnel au PER pro.
ALTER TABLE "Household" ADD COLUMN "perCompany" INTEGER NOT NULL DEFAULT 0;
UPDATE "Household" SET "perCompany" = "perSelf", "perSelf" = 0
  WHERE "perSelfByCompany" AND "selfEmployedIncome" IS NULL;
ALTER TABLE "Household" DROP COLUMN "perSelfByCompany";
