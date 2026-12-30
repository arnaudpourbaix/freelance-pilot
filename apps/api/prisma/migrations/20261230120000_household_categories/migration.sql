-- Catégories du foyer créées dans les Paramètres, avec ou sans usage ; les catégories
-- exceptionnelles en deviennent une colonne (les marques déjà posées sont gardées).
ALTER TABLE "ExceptionalCategory" RENAME TO "HouseholdCategory";
ALTER SEQUENCE "ExceptionalCategory_id_seq" RENAME TO "HouseholdCategory_id_seq";
ALTER TABLE "HouseholdCategory" RENAME CONSTRAINT "ExceptionalCategory_pkey" TO "HouseholdCategory_pkey";
ALTER TABLE "HouseholdCategory" RENAME CONSTRAINT "ExceptionalCategory_userId_fkey" TO "HouseholdCategory_userId_fkey";
ALTER INDEX "ExceptionalCategory_userId_category_key" RENAME TO "HouseholdCategory_userId_category_key";

ALTER TABLE "HouseholdCategory" ADD COLUMN "exceptional" BOOLEAN NOT NULL DEFAULT false;
UPDATE "HouseholdCategory" SET "exceptional" = true;
