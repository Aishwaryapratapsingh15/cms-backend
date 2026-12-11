-- AlterTable
ALTER TABLE "newsletter_campaigns" ADD COLUMN     "blocks" JSONB,
ADD COLUMN     "settings" JSONB;

-- AlterTable
ALTER TABLE "newsletter_templates" ADD COLUMN     "blocks" JSONB,
ADD COLUMN     "settings" JSONB;
