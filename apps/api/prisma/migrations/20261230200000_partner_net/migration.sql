-- Net à payer avant impôt annuel du conjoint : ce qui arrive sur le compte (le net imposable
-- reste pour l'impôt et la CAF). Null : pas encore saisi.
ALTER TABLE "Household" ADD COLUMN "partnerNet" INTEGER;
