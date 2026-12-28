-- Forme de la société (EURL ou SASU), capital et compte courant, dividendes versés mois par mois.
ALTER TABLE "Household" ADD COLUMN "legalForm" TEXT NOT NULL DEFAULT 'EURL';
ALTER TABLE "Household" ADD COLUMN "shareCapital" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Household" ADD COLUMN "currentAccount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Household" ADD COLUMN "dividends" JSONB;
ALTER TABLE "Household" ADD COLUMN "dividendsProgressive" BOOLEAN NOT NULL DEFAULT false;
