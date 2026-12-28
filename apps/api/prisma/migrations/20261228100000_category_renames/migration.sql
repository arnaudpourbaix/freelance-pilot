-- Catégories du foyer renommées : le classement de départ prend le nouveau nom.
CREATE TABLE "CategoryRename" (
    "id" SERIAL NOT NULL,
    "from" TEXT NOT NULL,
    "to" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,

    CONSTRAINT "CategoryRename_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CategoryRename_userId_from_key" ON "CategoryRename"("userId", "from");

ALTER TABLE "CategoryRename" ADD CONSTRAINT "CategoryRename_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
