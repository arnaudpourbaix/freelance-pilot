-- Âge maximum des repérages à trier (jours depuis leur réception) ; null : aucun tri.
ALTER TABLE "User" ADD COLUMN "maxCaptureAgeDays" INTEGER DEFAULT 30;
