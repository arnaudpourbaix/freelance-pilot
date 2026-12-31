-- Connecteurs facultatifs (Hiway) : comptes reliés et identifiant de l'opération chez eux.
ALTER TABLE "BankTransaction" ADD COLUMN "externalId" TEXT;
CREATE UNIQUE INDEX "BankTransaction_userId_account_externalId_key" ON "BankTransaction"("userId", "account", "externalId");

CREATE TABLE "ConnectorClient" (
    "id" SERIAL NOT NULL,
    "provider" TEXT NOT NULL,
    "redirectUri" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ConnectorClient_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ConnectorClient_provider_redirectUri_key" ON "ConnectorClient"("provider", "redirectUri");

CREATE TABLE "Connection" (
    "id" SERIAL NOT NULL,
    "provider" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "refreshToken" TEXT NOT NULL,
    "expired" BOOLEAN NOT NULL DEFAULT false,
    "lastSyncAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" INTEGER NOT NULL,
    CONSTRAINT "Connection_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Connection_userId_provider_key" ON "Connection"("userId", "provider");
ALTER TABLE "Connection" ADD CONSTRAINT "Connection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
