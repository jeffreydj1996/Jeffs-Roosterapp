-- AlterTable
ALTER TABLE "User" ADD COLUMN     "requiresMentor" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "ShiftTemplateItem" ADD COLUMN     "breakMinutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "mentorCapacity" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "minLeaders" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Shift" ADD COLUMN     "mentorCapacity" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "minLeaders" INTEGER NOT NULL DEFAULT 0;

