-- CreateTable
CREATE TABLE "Share" (
    "id" SERIAL NOT NULL,
    "guestEmail" TEXT NOT NULL,
    "access" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ownerId" INTEGER NOT NULL,

    CONSTRAINT "Share_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinanceGoals" (
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "userId" INTEGER NOT NULL,

    CONSTRAINT "FinanceGoals_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE INDEX "Share_guestEmail_idx" ON "Share"("guestEmail");

-- CreateIndex
CREATE UNIQUE INDEX "Share_ownerId_guestEmail_key" ON "Share"("ownerId", "guestEmail");

-- AddForeignKey
ALTER TABLE "Share" ADD CONSTRAINT "Share_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceGoals" ADD CONSTRAINT "FinanceGoals_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
