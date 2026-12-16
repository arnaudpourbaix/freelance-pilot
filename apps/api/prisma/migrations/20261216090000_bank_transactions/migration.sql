-- Opérations bancaires importées (relevés OFX) et règles de classement par commerce.
-- CreateTable
CREATE TABLE "BankTransaction" (
    "id" SERIAL NOT NULL,
    "fitid" TEXT,
    "date" DATE NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "label" TEXT NOT NULL,
    "memo" TEXT NOT NULL DEFAULT '',
    "merchant" TEXT NOT NULL,
    "category" TEXT,
    "classifiedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" INTEGER NOT NULL,

    CONSTRAINT "BankTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CategoryRule" (
    "id" SERIAL NOT NULL,
    "merchant" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,

    CONSTRAINT "CategoryRule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BankTransaction_userId_date_idx" ON "BankTransaction"("userId", "date");

-- CreateIndex
CREATE INDEX "BankTransaction_userId_merchant_idx" ON "BankTransaction"("userId", "merchant");

-- CreateIndex
CREATE UNIQUE INDEX "BankTransaction_userId_fitid_key" ON "BankTransaction"("userId", "fitid");

-- CreateIndex
CREATE UNIQUE INDEX "CategoryRule_userId_merchant_key" ON "CategoryRule"("userId", "merchant");

-- AddForeignKey
ALTER TABLE "BankTransaction" ADD CONSTRAINT "BankTransaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CategoryRule" ADD CONSTRAINT "CategoryRule_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
