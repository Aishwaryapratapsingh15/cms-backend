-- AlterTable: add nullable first so existing subscribers can be backfilled.
ALTER TABLE "newsletter_subscribers"
  ADD COLUMN "unsubscribeToken" TEXT,
  ADD COLUMN "unsubscribedAt" TIMESTAMP(3);

UPDATE "newsletter_subscribers"
SET "unsubscribeToken" = gen_random_uuid()::text
WHERE "unsubscribeToken" IS NULL;

ALTER TABLE "newsletter_subscribers" ALTER COLUMN "unsubscribeToken" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "newsletter_subscribers_unsubscribeToken_key"
  ON "newsletter_subscribers"("unsubscribeToken");
