-- Mois écoulés figés et PER pro versé mois par mois.
ALTER TABLE "Household" ADD COLUMN "companyPerPayments" JSONB,
ADD COLUMN "frozen" JSONB;
