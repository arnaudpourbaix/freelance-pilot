-- Budget du foyer : dépenses prévues par ligne et dépenses réelles (mois ou semaine).
-- CreateTable
CREATE TABLE "BudgetLine" (
    "id" SERIAL NOT NULL,
    "year" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "rhythm" TEXT NOT NULL DEFAULT 'MONTH',
    "recurring" BOOLEAN NOT NULL DEFAULT true,
    "amounts" JSONB NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "userId" INTEGER NOT NULL,

    CONSTRAINT "BudgetLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BudgetActual" (
    "id" SERIAL NOT NULL,
    "date" DATE NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "lineId" INTEGER NOT NULL,

    CONSTRAINT "BudgetActual_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BudgetLine_userId_year_idx" ON "BudgetLine"("userId", "year");

-- CreateIndex
CREATE UNIQUE INDEX "BudgetActual_lineId_date_key" ON "BudgetActual"("lineId", "date");

-- AddForeignKey
ALTER TABLE "BudgetLine" ADD CONSTRAINT "BudgetLine_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BudgetActual" ADD CONSTRAINT "BudgetActual_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "BudgetLine"("id") ON DELETE CASCADE ON UPDATE CASCADE;
