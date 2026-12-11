-- CreateEnum
CREATE TYPE "SuppressionReason" AS ENUM ('BOUNCE', 'COMPLAINT');

-- AlterTable: blogs (opt-in auto-notify of subscribers on publish)
ALTER TABLE "blogs"
  ADD COLUMN "notifySubscribers" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "subscribersNotifiedAt" TIMESTAMP(3);

-- AlterTable: subscribers. confirmToken is added nullable so existing rows can be backfilled.
ALTER TABLE "newsletter_subscribers"
  ADD COLUMN "confirmToken" TEXT,
  ADD COLUMN "confirmationSentAt" TIMESTAMP(3),
  ADD COLUMN "confirmedAt" TIMESTAMP(3),
  ADD COLUMN "suppressedAt" TIMESTAMP(3),
  ADD COLUMN "suppressionReason" "SuppressionReason";

UPDATE "newsletter_subscribers"
SET "confirmToken" = gen_random_uuid()::text
WHERE "confirmToken" IS NULL;

ALTER TABLE "newsletter_subscribers" ALTER COLUMN "confirmToken" SET NOT NULL;

-- Everyone already on the list signed up before double opt-in existed; treat
-- them as confirmed so the next campaign does not silently skip them all.
UPDATE "newsletter_subscribers"
SET "confirmedAt" = "createdAt"
WHERE "confirmedAt" IS NULL;

-- AlterTable: engagement tracking
ALTER TABLE "newsletter_deliveries"
  ADD COLUMN "clickCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "clickedAt" TIMESTAMP(3),
  ADD COLUMN "openCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "openedAt" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "newsletter_subscribers_confirmToken_key" ON "newsletter_subscribers"("confirmToken");
