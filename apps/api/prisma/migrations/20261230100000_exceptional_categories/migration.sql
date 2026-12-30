-- Catégories du foyer exceptionnelles : financées par l'épargne, hors du revenu nécessaire pour vivre.
CREATE TABLE "ExceptionalCategory" (
    "id" SERIAL NOT NULL,
    "category" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,

    CONSTRAINT "ExceptionalCategory_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ExceptionalCategory_userId_category_key" ON "ExceptionalCategory"("userId", "category");

ALTER TABLE "ExceptionalCategory" ADD CONSTRAINT "ExceptionalCategory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
