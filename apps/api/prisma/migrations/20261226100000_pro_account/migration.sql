-- Opérations et règles du compte pro (EURL) à côté de celles du compte du foyer.
ALTER TABLE "BankTransaction" ADD COLUMN "account" TEXT NOT NULL DEFAULT 'PERSO';
ALTER TABLE "CategoryRule" ADD COLUMN "account" TEXT NOT NULL DEFAULT 'PERSO';

DROP INDEX "BankTransaction_userId_date_idx";
DROP INDEX "BankTransaction_userId_fitid_key";
DROP INDEX "CategoryRule_userId_merchant_key";

CREATE INDEX "BankTransaction_userId_account_date_idx" ON "BankTransaction"("userId", "account", "date");
CREATE UNIQUE INDEX "BankTransaction_userId_account_fitid_key" ON "BankTransaction"("userId", "account", "fitid");
CREATE UNIQUE INDEX "CategoryRule_userId_account_merchant_key" ON "CategoryRule"("userId", "account", "merchant");
