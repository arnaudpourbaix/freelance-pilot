-- Sous-catégories : une catégorie du foyer rattachée à une catégorie parente (un seul niveau).
ALTER TABLE "HouseholdCategory" ADD COLUMN "parent" TEXT;
