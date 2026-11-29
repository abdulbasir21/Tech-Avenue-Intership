-- AlterEnum
BEGIN;
CREATE TYPE "leave_status_new" AS ENUM ('PENDING_MANAGER', 'PENDING_HR', 'PENDING_ADMIN', 'APPROVED', 'REJECTED', 'CANCELLED');
ALTER TABLE "public"."leave_requests" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "leave_requests" ALTER COLUMN "status" TYPE "leave_status_new" USING ("status"::text::"leave_status_new");
ALTER TYPE "leave_status" RENAME TO "leave_status_old";
ALTER TYPE "leave_status_new" RENAME TO "leave_status";
DROP TYPE "public"."leave_status_old";
ALTER TABLE "leave_requests" ALTER COLUMN "status" SET DEFAULT 'PENDING_MANAGER';
COMMIT;

-- AlterEnum
ALTER TYPE "notification_type" ADD VALUE 'LEAVE_MANAGER_APPROVED';

-- AlterEnum
ALTER TYPE "user_role" ADD VALUE 'HR';

-- AlterTable
ALTER TABLE "leave_policies" ADD COLUMN     "monthly_limit" DECIMAL(4,1);

-- AlterTable
ALTER TABLE "leave_requests" ADD COLUMN     "has_overlap_warning" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "manager_comment" TEXT,
ADD COLUMN     "manager_reviewed_at" TIMESTAMPTZ,
ADD COLUMN     "manager_reviewed_by" UUID,
ALTER COLUMN "status" SET DEFAULT 'PENDING_MANAGER';

-- CreateIndex
CREATE INDEX "leave_requests_manager_reviewed_by_idx" ON "leave_requests"("manager_reviewed_by");

-- AddForeignKey
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_manager_reviewed_by_fkey" FOREIGN KEY ("manager_reviewed_by") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- CheckConstraint
ALTER TABLE "leave_policies" ADD CONSTRAINT "chk_leave_policies_monthly_limit_positive" CHECK ("monthly_limit" IS NULL OR "monthly_limit" > 0);
