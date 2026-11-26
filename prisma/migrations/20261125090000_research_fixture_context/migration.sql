ALTER TABLE "ComprehensiveResearch" ADD COLUMN "sourceFactoryRunId" TEXT;
ALTER TABLE "ComprehensiveResearch" ADD COLUMN "channel" TEXT;
ALTER TABLE "ComprehensiveResearch" ADD COLUMN "contentGoal" TEXT;
ALTER TABLE "ComprehensiveResearch" ADD COLUMN "dataOrigin" TEXT NOT NULL DEFAULT 'REAL_SOURCE';
ALTER TABLE "ComprehensiveResearch" ADD COLUMN "marketCompleteness" TEXT NOT NULL DEFAULT 'NOT_EVALUATED';

ALTER TABLE "ComprehensiveFinding" ADD COLUMN "dataOrigin" TEXT NOT NULL DEFAULT 'UNKNOWN';
ALTER TABLE "ComprehensiveFinding" ADD COLUMN "usefulFor" TEXT;

ALTER TABLE "FactoryRun" ADD COLUMN "researchId" TEXT;
