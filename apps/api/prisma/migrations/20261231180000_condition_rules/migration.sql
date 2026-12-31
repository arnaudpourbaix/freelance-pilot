-- Règles de classement selon le montant ou le jour, devant les règles des commerces.
CREATE TABLE "ConditionRule" (
    "id" SERIAL NOT NULL,
    "text" TEXT NOT NULL,
    "minAmount" DOUBLE PRECISION,
    "maxAmount" DOUBLE PRECISION,
    "days" TEXT,
    "category" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    CONSTRAINT "ConditionRule_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ConditionRule_userId_position_idx" ON "ConditionRule"("userId", "position");
ALTER TABLE "ConditionRule" ADD CONSTRAINT "ConditionRule_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
