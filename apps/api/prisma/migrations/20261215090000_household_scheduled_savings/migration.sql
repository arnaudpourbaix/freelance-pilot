-- Épargne programmée chaque mois (assurances vie…), pour suivre l'épargne mois par mois.
ALTER TABLE "Household" ADD COLUMN "scheduledSavings" INTEGER NOT NULL DEFAULT 0;
