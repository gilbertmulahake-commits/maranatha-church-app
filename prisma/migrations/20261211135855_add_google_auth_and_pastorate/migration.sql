/*
  Warnings:

  - A unique constraint covering the columns `[google_workspace_id]` on the table `User` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "Role" ADD VALUE 'NATIONAL_SECRETARY';
ALTER TYPE "Role" ADD VALUE 'PASTORATE_PASTOR';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "google_workspace_id" TEXT,
ADD COLUMN     "pastorate_id" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "User_google_workspace_id_key" ON "User"("google_workspace_id");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_pastorate_id_fkey" FOREIGN KEY ("pastorate_id") REFERENCES "Pastorate"("id") ON DELETE SET NULL ON UPDATE CASCADE;
