-- Technos qui écartent d'office un repérage quand elles sont sa seule exigence.
ALTER TABLE "User" ADD COLUMN "soloExcludedTechs" TEXT[] DEFAULT ARRAY[]::TEXT[];
