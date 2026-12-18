-- AlterTable
ALTER TABLE "User" ADD COLUMN     "active" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "contractEnd" TIMESTAMP(3),
ADD COLUMN     "contractStart" TIMESTAMP(3),
ADD COLUMN     "maxDailyMinutes" INTEGER,
ADD COLUMN     "maxWeeklyMinutes" INTEGER,
ADD COLUMN     "minRestMinutes" INTEGER,
ADD COLUMN     "planningEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "skills" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "targetWeeklyMinutes" INTEGER,
ADD COLUMN     "workRoles" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "AvailabilityWeek" ADD COLUMN     "submittedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Shift" ADD COLUMN     "breakMinutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "requiredCount" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "FixedAvailability" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "weekday" INTEGER NOT NULL,
    "type" "AvailabilityType" NOT NULL,
    "time" TEXT,

    CONSTRAINT "FixedAvailability_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FixedAvailability_userId_weekday_key" ON "FixedAvailability"("userId", "weekday");

-- AddForeignKey
ALTER TABLE "FixedAvailability" ADD CONSTRAINT "FixedAvailability_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

