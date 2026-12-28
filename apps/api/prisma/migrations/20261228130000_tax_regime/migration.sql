-- Régime fiscal de la société : IS ou IR.
ALTER TABLE "Household" ADD COLUMN "taxRegime" TEXT NOT NULL DEFAULT 'IS';
