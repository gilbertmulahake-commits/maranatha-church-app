/*
  Warnings:

  - A unique constraint covering the columns `[channel,provider_request_id]` on the table `PaymentIntent` will be added. If there are existing duplicate values, this will fail.

*/
-- DropIndex
DROP INDEX "PaymentIntent_provider_request_id_idx";

-- CreateIndex
CREATE UNIQUE INDEX "PaymentIntent_channel_provider_request_id_key" ON "PaymentIntent"("channel", "provider_request_id");
