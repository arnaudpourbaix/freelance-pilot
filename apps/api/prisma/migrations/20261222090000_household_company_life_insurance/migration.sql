-- Assurance vie à ton nom payée par l'EURL : rémunération (cotisations, impôt, CAF), pas une charge.
ALTER TABLE "Household" ADD COLUMN "companyLifeInsurance" INTEGER NOT NULL DEFAULT 0;
