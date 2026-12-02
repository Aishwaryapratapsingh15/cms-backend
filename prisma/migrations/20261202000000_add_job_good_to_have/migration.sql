-- AlterTable
ALTER TABLE "jobs" ADD COLUMN     "goodToHave" TEXT[] DEFAULT ARRAY[]::TEXT[];
