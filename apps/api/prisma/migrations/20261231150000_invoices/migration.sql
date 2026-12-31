-- Factures émises, lues chez un connecteur (Hiway), et leurs alertes.
ALTER TYPE "NotificationType" ADD VALUE 'INVOICE_OVERDUE';
ALTER TYPE "NotificationType" ADD VALUE 'INVOICE_MISSING';
ALTER TYPE "NotificationType" ADD VALUE 'INVOICE_GAP';

CREATE TABLE "Invoice" (
    "id" SERIAL NOT NULL,
    "externalId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "clientName" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "issuedOn" DATE NOT NULL,
    "dueOn" DATE NOT NULL,
    "total" DOUBLE PRECISION NOT NULL,
    "vat" DOUBLE PRECISION NOT NULL,
    "paid" DOUBLE PRECISION NOT NULL,
    "workYear" INTEGER NOT NULL,
    "workMonth" INTEGER NOT NULL,
    "seenAt" TIMESTAMP(3) NOT NULL,
    "userId" INTEGER NOT NULL,
    CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Invoice_userId_externalId_key" ON "Invoice"("userId", "externalId");
CREATE INDEX "Invoice_userId_workYear_idx" ON "Invoice"("userId", "workYear");
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
