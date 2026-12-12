-- CreateTable
CREATE TABLE "NotificationOutbox" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "recipient_id" TEXT NOT NULL,
    "event_id" TEXT,
    "payload_json" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Pending',
    "retry_count" INTEGER NOT NULL DEFAULT 0,
    "error_message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMP(3),

    CONSTRAINT "NotificationOutbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "NotificationOutbox_status_created_at_idx" ON "NotificationOutbox"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationOutbox_type_recipient_id_event_id_key" ON "NotificationOutbox"("type", "recipient_id", "event_id");
