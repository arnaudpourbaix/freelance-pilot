-- Comptes du foyer : soldes au 1er janvier et virements vers les livrets.
CREATE TABLE "HouseholdSavings" (
    "year" INTEGER NOT NULL,
    "checking" INTEGER,
    "savings" INTEGER,
    "lifeInsurance" INTEGER,
    "per" INTEGER,
    "transfers" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "userId" INTEGER NOT NULL,

    CONSTRAINT "HouseholdSavings_pkey" PRIMARY KEY ("userId","year")
);

ALTER TABLE "HouseholdSavings" ADD CONSTRAINT "HouseholdSavings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
