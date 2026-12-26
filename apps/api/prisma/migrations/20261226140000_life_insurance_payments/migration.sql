-- Assurance vie payée par l'EURL, saisie mois par mois.
ALTER TABLE "Household" ADD COLUMN "companyLifeInsurancePayments" JSONB;
