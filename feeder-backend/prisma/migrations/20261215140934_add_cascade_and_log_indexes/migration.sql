-- DropForeignKey
ALTER TABLE "Schedule" DROP CONSTRAINT IF EXISTS "Schedule_userId_fkey";

-- AddForeignKey
ALTER TABLE "Schedule" ADD CONSTRAINT "Schedule_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Log_createdAt_idx" ON "Log"("createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ScheduleAuditLog_createdAt_idx" ON "ScheduleAuditLog"("createdAt");