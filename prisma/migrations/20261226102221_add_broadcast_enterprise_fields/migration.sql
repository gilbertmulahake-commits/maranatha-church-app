-- AlterTable
ALTER TABLE "BroadcastCampaign" ADD COLUMN     "attachments" JSONB,
ADD COLUMN     "reply_to" TEXT,
ADD COLUMN     "scheduled_at" TIMESTAMP(3),
ADD COLUMN     "sent_at" TIMESTAMP(3),
ADD COLUMN     "template_id" TEXT,
ADD COLUMN     "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ALTER COLUMN "status" SET DEFAULT 'Draft';

-- AlterTable
ALTER TABLE "BroadcastRecipient" ADD COLUMN     "claimed_at" TIMESTAMP(3),
ADD COLUMN     "retry_count" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "BroadcastTemplate" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body_html" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BroadcastTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BroadcastTemplate_name_created_by_key" ON "BroadcastTemplate"("name", "created_by");

-- CreateIndex
CREATE INDEX "BroadcastRecipient_campaign_id_status_idx" ON "BroadcastRecipient"("campaign_id", "status");

-- AddForeignKey
ALTER TABLE "BroadcastCampaign" ADD CONSTRAINT "BroadcastCampaign_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "BroadcastTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;
