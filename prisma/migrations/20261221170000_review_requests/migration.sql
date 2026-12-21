ALTER TABLE "Week" ADD COLUMN "reviewRequestedAt" TIMESTAMP(3),
ADD COLUMN "reviewRequestedById" INTEGER,
ADD COLUMN "reviewFingerprint" TEXT,
ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 0;
CREATE TABLE "RosterRevision" (
  "id" SERIAL NOT NULL, "weekId" INTEGER NOT NULL, "version" INTEGER NOT NULL,
  "snapshot" JSONB NOT NULL, "actorId" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RosterRevision_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RosterRevision_weekId_version_key" ON "RosterRevision"("weekId", "version");
ALTER TABLE "RosterRevision" ADD CONSTRAINT "RosterRevision_weekId_fkey" FOREIGN KEY ("weekId") REFERENCES "Week"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE TABLE "SwapRequest" (
  "id" SERIAL NOT NULL, "companyId" INTEGER NOT NULL, "weekId" INTEGER NOT NULL,
  "requesterId" INTEGER NOT NULL, "counterpartyId" INTEGER NOT NULL,
  "requesterAssignmentId" INTEGER NOT NULL, "counterpartyAssignmentId" INTEGER,
  "requesterShiftId" INTEGER NOT NULL, "counterpartyShiftId" INTEGER,
  "status" TEXT NOT NULL DEFAULT 'PENDING_COLLEAGUE',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SwapRequest_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SwapRequest_companyId_status_idx" ON "SwapRequest"("companyId", "status");
CREATE INDEX "SwapRequest_requesterId_idx" ON "SwapRequest"("requesterId");
CREATE INDEX "SwapRequest_counterpartyId_idx" ON "SwapRequest"("counterpartyId");
