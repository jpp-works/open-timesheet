-- CreateEnum
CREATE TYPE "AccessRole" AS ENUM ('USER', 'PM', 'ADMIN');

-- CreateEnum
CREATE TYPE "MemberStatus" AS ENUM ('INVITED', 'ACTIVE', 'INACTIVE', 'ANONYMIZED');

-- CreateEnum
CREATE TYPE "CompanyStatus" AS ENUM ('SETUP', 'ACTIVE', 'SUSPENDED', 'CLOSING');

-- CreateEnum
CREATE TYPE "ProjectStatus" AS ENUM ('ACTIVE', 'CLOSED');

-- CreateEnum
CREATE TYPE "PhaseStatus" AS ENUM ('ACTIVE', 'CLOSED');

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "CalendarDayType" AS ENUM ('MUNICIPAL', 'COMPANY');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('HOURS_SUBMITTED', 'HOURS_APPROVED', 'HOURS_REJECTED', 'UNLOCK_REQUESTED', 'UNLOCK_DECIDED', 'ABSENCE_REQUESTED', 'ABSENCE_DECIDED');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "emailVerified" BOOLEAN NOT NULL DEFAULT false,
    "image" TEXT,
    "twoFactorEnabled" BOOLEAN DEFAULT true,
    "locale" TEXT NOT NULL DEFAULT 'pt',
    "isDeveloper" BOOLEAN NOT NULL DEFAULT false,
    "mustChangePassword" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "token" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "userId" TEXT NOT NULL,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Account" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "accessToken" TEXT,
    "refreshToken" TEXT,
    "idToken" TEXT,
    "accessTokenExpiresAt" TIMESTAMP(3),
    "refreshTokenExpiresAt" TIMESTAMP(3),
    "scope" TEXT,
    "password" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Verification" (
    "id" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Verification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TwoFactor" (
    "id" TEXT NOT NULL,
    "secret" TEXT NOT NULL,
    "backupCodes" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "verified" BOOLEAN DEFAULT true,
    "failedVerificationCount" INTEGER DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),

    CONSTRAINT "TwoFactor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RateLimit" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "lastRequest" BIGINT NOT NULL,

    CONSTRAINT "RateLimit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Company" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "logoKey" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'EUR',
    "status" "CompanyStatus" NOT NULL DEFAULT 'SETUP',
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "deletionScheduledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Company_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompanySettings" (
    "companyId" TEXT NOT NULL,
    "weekendEntryAllowed" BOOLEAN NOT NULL DEFAULT false,
    "weekendCountsAsOvertime" BOOLEAN NOT NULL DEFAULT false,
    "overtimeAllowed" BOOLEAN NOT NULL DEFAULT true,
    "maxDailyHoursTenths" INTEGER NOT NULL DEFAULT 100,
    "amberThresholdPct" INTEGER NOT NULL DEFAULT 75,
    "redThresholdPct" INTEGER NOT NULL DEFAULT 100,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompanySettings_pkey" PRIMARY KEY ("companyId")
);

-- CreateTable
CREATE TABLE "ScheduleChange" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "memberId" TEXT,
    "weeklyHoursTenths" INTEGER NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScheduleChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Member" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "jobTitle" TEXT NOT NULL,
    "access" "AccessRole" NOT NULL DEFAULT 'USER',
    "baseRateCents" INTEGER NOT NULL,
    "vacationBaseDays" INTEGER NOT NULL,
    "notificationEmails" BOOLEAN NOT NULL DEFAULT true,
    "status" "MemberStatus" NOT NULL DEFAULT 'INVITED',
    "anonymizedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Member_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Project" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "client" TEXT NOT NULL,
    "targetMarginBp" INTEGER NOT NULL,
    "status" "ProjectStatus" NOT NULL DEFAULT 'ACTIVE',
    "startDate" DATE,
    "endDate" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Project_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectManager" (
    "companyId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectManager_pkey" PRIMARY KEY ("projectId","memberId")
);

-- CreateTable
CREATE TABLE "Phase" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "budgetCents" INTEGER NOT NULL,
    "status" "PhaseStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "Phase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PhaseMember" (
    "companyId" TEXT NOT NULL,
    "phaseId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "rateCents" INTEGER NOT NULL,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PhaseMember_pkey" PRIMARY KEY ("phaseId","memberId")
);

-- CreateTable
CREATE TABLE "InternalActivity" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InternalActivity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AbsenceType" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "systemKey" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AbsenceType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CalendarDay" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "type" "CalendarDayType" NOT NULL,
    "name" TEXT NOT NULL,
    "month" INTEGER,
    "day" INTEGER,
    "date" DATE,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CalendarDay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimesheetWeek" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "weekStart" DATE NOT NULL,
    "submittedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TimesheetWeek_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimesheetLine" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "weekId" TEXT NOT NULL,
    "phaseId" TEXT,
    "internalActivityId" TEXT,
    "absenceTypeId" TEXT,
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TimesheetLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimeEntry" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "lineId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "phaseId" TEXT,
    "date" DATE NOT NULL,
    "hoursTenths" INTEGER NOT NULL,
    "isOvertime" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'DRAFT',
    "submittedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "approvedRateCents" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TimeEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AbsenceRequest" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "absenceTypeId" TEXT NOT NULL,
    "lineId" TEXT,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'SUBMITTED',
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decisionNote" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AbsenceRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Absence" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "absenceTypeId" TEXT NOT NULL,
    "requestId" TEXT,
    "lineId" TEXT,
    "date" DATE NOT NULL,
    "hoursTenths" INTEGER NOT NULL,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Absence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UnlockRequest" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "phaseId" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'SUBMITTED',
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decisionNote" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "UnlockRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VacationBalance" (
    "companyId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "baseDays" INTEGER NOT NULL,
    "carriedOverDays" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VacationBalance_pkey" PRIMARY KEY ("memberId","year")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "recipientId" TEXT NOT NULL,
    "type" "NotificationType" NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "companyId" TEXT,
    "actorUserId" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Session_token_key" ON "Session"("token");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "Account_userId_idx" ON "Account"("userId");

-- CreateIndex
CREATE INDEX "Verification_identifier_idx" ON "Verification"("identifier");

-- CreateIndex
CREATE INDEX "TwoFactor_userId_idx" ON "TwoFactor"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "RateLimit_key_key" ON "RateLimit"("key");

-- CreateIndex
CREATE INDEX "ScheduleChange_companyId_memberId_effectiveFrom_idx" ON "ScheduleChange"("companyId", "memberId", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "Member_userId_key" ON "Member"("userId");

-- CreateIndex
CREATE INDEX "Member_companyId_status_idx" ON "Member"("companyId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Member_companyId_id_key" ON "Member"("companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Project_companyId_code_key" ON "Project"("companyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "Project_companyId_id_key" ON "Project"("companyId", "id");

-- CreateIndex
CREATE INDEX "ProjectManager_companyId_memberId_idx" ON "ProjectManager"("companyId", "memberId");

-- CreateIndex
CREATE INDEX "Phase_companyId_projectId_idx" ON "Phase"("companyId", "projectId");

-- CreateIndex
CREATE UNIQUE INDEX "Phase_companyId_id_key" ON "Phase"("companyId", "id");

-- CreateIndex
CREATE INDEX "PhaseMember_companyId_memberId_idx" ON "PhaseMember"("companyId", "memberId");

-- CreateIndex
CREATE UNIQUE INDEX "InternalActivity_companyId_id_key" ON "InternalActivity"("companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AbsenceType_companyId_id_key" ON "AbsenceType"("companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AbsenceType_companyId_systemKey_key" ON "AbsenceType"("companyId", "systemKey");

-- CreateIndex
CREATE INDEX "CalendarDay_companyId_type_idx" ON "CalendarDay"("companyId", "type");

-- CreateIndex
CREATE INDEX "TimesheetWeek_companyId_submittedAt_idx" ON "TimesheetWeek"("companyId", "submittedAt");

-- CreateIndex
CREATE UNIQUE INDEX "TimesheetWeek_memberId_weekStart_key" ON "TimesheetWeek"("memberId", "weekStart");

-- CreateIndex
CREATE UNIQUE INDEX "TimesheetWeek_companyId_id_key" ON "TimesheetWeek"("companyId", "id");

-- CreateIndex
CREATE INDEX "TimesheetLine_companyId_weekId_idx" ON "TimesheetLine"("companyId", "weekId");

-- CreateIndex
CREATE UNIQUE INDEX "TimesheetLine_companyId_id_key" ON "TimesheetLine"("companyId", "id");

-- CreateIndex
CREATE INDEX "TimeEntry_companyId_phaseId_status_date_idx" ON "TimeEntry"("companyId", "phaseId", "status", "date");

-- CreateIndex
CREATE INDEX "TimeEntry_companyId_memberId_date_idx" ON "TimeEntry"("companyId", "memberId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "TimeEntry_lineId_date_key" ON "TimeEntry"("lineId", "date");

-- CreateIndex
CREATE INDEX "AbsenceRequest_companyId_status_idx" ON "AbsenceRequest"("companyId", "status");

-- CreateIndex
CREATE INDEX "AbsenceRequest_companyId_memberId_startDate_idx" ON "AbsenceRequest"("companyId", "memberId", "startDate");

-- CreateIndex
CREATE UNIQUE INDEX "AbsenceRequest_companyId_id_key" ON "AbsenceRequest"("companyId", "id");

-- CreateIndex
CREATE INDEX "Absence_companyId_memberId_date_idx" ON "Absence"("companyId", "memberId", "date");

-- CreateIndex
CREATE INDEX "Absence_companyId_status_idx" ON "Absence"("companyId", "status");

-- CreateIndex
CREATE INDEX "UnlockRequest_companyId_status_idx" ON "UnlockRequest"("companyId", "status");

-- CreateIndex
CREATE INDEX "VacationBalance_companyId_year_idx" ON "VacationBalance"("companyId", "year");

-- CreateIndex
CREATE INDEX "Notification_companyId_recipientId_readAt_idx" ON "Notification"("companyId", "recipientId", "readAt");

-- CreateIndex
CREATE INDEX "AuditLog_companyId_entityType_entityId_idx" ON "AuditLog"("companyId", "entityType", "entityId");

-- CreateIndex
CREATE INDEX "AuditLog_companyId_at_idx" ON "AuditLog"("companyId", "at");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Account" ADD CONSTRAINT "Account_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TwoFactor" ADD CONSTRAINT "TwoFactor_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanySettings" ADD CONSTRAINT "CompanySettings_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleChange" ADD CONSTRAINT "ScheduleChange_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleChange" ADD CONSTRAINT "ScheduleChange_companyId_memberId_fkey" FOREIGN KEY ("companyId", "memberId") REFERENCES "Member"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectManager" ADD CONSTRAINT "ProjectManager_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectManager" ADD CONSTRAINT "ProjectManager_companyId_projectId_fkey" FOREIGN KEY ("companyId", "projectId") REFERENCES "Project"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectManager" ADD CONSTRAINT "ProjectManager_companyId_memberId_fkey" FOREIGN KEY ("companyId", "memberId") REFERENCES "Member"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Phase" ADD CONSTRAINT "Phase_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Phase" ADD CONSTRAINT "Phase_companyId_projectId_fkey" FOREIGN KEY ("companyId", "projectId") REFERENCES "Project"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PhaseMember" ADD CONSTRAINT "PhaseMember_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PhaseMember" ADD CONSTRAINT "PhaseMember_companyId_phaseId_fkey" FOREIGN KEY ("companyId", "phaseId") REFERENCES "Phase"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PhaseMember" ADD CONSTRAINT "PhaseMember_companyId_memberId_fkey" FOREIGN KEY ("companyId", "memberId") REFERENCES "Member"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InternalActivity" ADD CONSTRAINT "InternalActivity_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AbsenceType" ADD CONSTRAINT "AbsenceType_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CalendarDay" ADD CONSTRAINT "CalendarDay_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimesheetWeek" ADD CONSTRAINT "TimesheetWeek_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimesheetWeek" ADD CONSTRAINT "TimesheetWeek_companyId_memberId_fkey" FOREIGN KEY ("companyId", "memberId") REFERENCES "Member"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimesheetLine" ADD CONSTRAINT "TimesheetLine_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimesheetLine" ADD CONSTRAINT "TimesheetLine_companyId_weekId_fkey" FOREIGN KEY ("companyId", "weekId") REFERENCES "TimesheetWeek"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimesheetLine" ADD CONSTRAINT "TimesheetLine_companyId_phaseId_fkey" FOREIGN KEY ("companyId", "phaseId") REFERENCES "Phase"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimesheetLine" ADD CONSTRAINT "TimesheetLine_companyId_internalActivityId_fkey" FOREIGN KEY ("companyId", "internalActivityId") REFERENCES "InternalActivity"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimesheetLine" ADD CONSTRAINT "TimesheetLine_companyId_absenceTypeId_fkey" FOREIGN KEY ("companyId", "absenceTypeId") REFERENCES "AbsenceType"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_companyId_lineId_fkey" FOREIGN KEY ("companyId", "lineId") REFERENCES "TimesheetLine"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_companyId_memberId_fkey" FOREIGN KEY ("companyId", "memberId") REFERENCES "Member"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_companyId_phaseId_fkey" FOREIGN KEY ("companyId", "phaseId") REFERENCES "Phase"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_companyId_decidedById_fkey" FOREIGN KEY ("companyId", "decidedById") REFERENCES "Member"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AbsenceRequest" ADD CONSTRAINT "AbsenceRequest_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AbsenceRequest" ADD CONSTRAINT "AbsenceRequest_companyId_memberId_fkey" FOREIGN KEY ("companyId", "memberId") REFERENCES "Member"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AbsenceRequest" ADD CONSTRAINT "AbsenceRequest_companyId_absenceTypeId_fkey" FOREIGN KEY ("companyId", "absenceTypeId") REFERENCES "AbsenceType"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AbsenceRequest" ADD CONSTRAINT "AbsenceRequest_companyId_lineId_fkey" FOREIGN KEY ("companyId", "lineId") REFERENCES "TimesheetLine"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AbsenceRequest" ADD CONSTRAINT "AbsenceRequest_companyId_decidedById_fkey" FOREIGN KEY ("companyId", "decidedById") REFERENCES "Member"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Absence" ADD CONSTRAINT "Absence_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Absence" ADD CONSTRAINT "Absence_companyId_memberId_fkey" FOREIGN KEY ("companyId", "memberId") REFERENCES "Member"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Absence" ADD CONSTRAINT "Absence_companyId_absenceTypeId_fkey" FOREIGN KEY ("companyId", "absenceTypeId") REFERENCES "AbsenceType"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Absence" ADD CONSTRAINT "Absence_companyId_requestId_fkey" FOREIGN KEY ("companyId", "requestId") REFERENCES "AbsenceRequest"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Absence" ADD CONSTRAINT "Absence_companyId_lineId_fkey" FOREIGN KEY ("companyId", "lineId") REFERENCES "TimesheetLine"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UnlockRequest" ADD CONSTRAINT "UnlockRequest_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UnlockRequest" ADD CONSTRAINT "UnlockRequest_companyId_memberId_fkey" FOREIGN KEY ("companyId", "memberId") REFERENCES "Member"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UnlockRequest" ADD CONSTRAINT "UnlockRequest_companyId_phaseId_fkey" FOREIGN KEY ("companyId", "phaseId") REFERENCES "Phase"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UnlockRequest" ADD CONSTRAINT "UnlockRequest_companyId_decidedById_fkey" FOREIGN KEY ("companyId", "decidedById") REFERENCES "Member"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VacationBalance" ADD CONSTRAINT "VacationBalance_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VacationBalance" ADD CONSTRAINT "VacationBalance_companyId_memberId_fkey" FOREIGN KEY ("companyId", "memberId") REFERENCES "Member"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_companyId_recipientId_fkey" FOREIGN KEY ("companyId", "recipientId") REFERENCES "Member"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ─────────────────────────────────────────────────────────────────────────────
-- Integrity constraints Prisma cannot express (written by hand).
-- Prisma ignores CHECKs, so it does not try to drop them in future migrations.
-- ─────────────────────────────────────────────────────────────────────────────

-- Hours in tenths, multiples of 0.5 h, between 0 and 24 h per day.
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_hours_check"
  CHECK ("hoursTenths" >= 0 AND "hoursTenths" <= 240 AND "hoursTenths" % 5 = 0);
ALTER TABLE "Absence" ADD CONSTRAINT "Absence_hours_check"
  CHECK ("hoursTenths" >= 0 AND "hoursTenths" <= 240 AND "hoursTenths" % 5 = 0);
ALTER TABLE "CompanySettings" ADD CONSTRAINT "CompanySettings_maxDaily_check"
  CHECK ("maxDailyHoursTenths" > 0 AND "maxDailyHoursTenths" <= 240 AND "maxDailyHoursTenths" % 5 = 0);
ALTER TABLE "ScheduleChange" ADD CONSTRAINT "ScheduleChange_hours_check"
  CHECK ("weeklyHoursTenths" > 0 AND "weeklyHoursTenths" <= 1680 AND "weeklyHoursTenths" % 5 = 0);

-- Money never negative.
ALTER TABLE "Member" ADD CONSTRAINT "Member_baseRate_check" CHECK ("baseRateCents" >= 0);
ALTER TABLE "Member" ADD CONSTRAINT "Member_vacation_check" CHECK ("vacationBaseDays" >= 0);
ALTER TABLE "Phase" ADD CONSTRAINT "Phase_budget_check" CHECK ("budgetCents" >= 0);
ALTER TABLE "PhaseMember" ADD CONSTRAINT "PhaseMember_rate_check" CHECK ("rateCents" >= 0);
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_rate_check"
  CHECK ("approvedRateCents" IS NULL OR "approvedRateCents" >= 0);

-- Target margin from 0 % to 99.99 %; traffic light with amber before red.
ALTER TABLE "Project" ADD CONSTRAINT "Project_margin_check"
  CHECK ("targetMarginBp" >= 0 AND "targetMarginBp" < 10000);
ALTER TABLE "CompanySettings" ADD CONSTRAINT "CompanySettings_thresholds_check"
  CHECK ("amberThresholdPct" > 0 AND "redThresholdPct" > "amberThresholdPct");

-- A grid line has exactly one target: phase, internal activity or absence.
ALTER TABLE "TimesheetLine" ADD CONSTRAINT "TimesheetLine_target_check"
  CHECK (num_nonnulls("phaseId", "internalActivityId", "absenceTypeId") = 1);

-- The week always starts on Monday (ISO).
ALTER TABLE "TimesheetWeek" ADD CONSTRAINT "TimesheetWeek_monday_check"
  CHECK (EXTRACT(ISODOW FROM "weekStart") = 1);

-- Periods end after they start.
ALTER TABLE "AbsenceRequest" ADD CONSTRAINT "AbsenceRequest_period_check" CHECK ("endDate" >= "startDate");
ALTER TABLE "UnlockRequest" ADD CONSTRAINT "UnlockRequest_period_check" CHECK ("endDate" >= "startDate");

-- Rejecting or refusing always requires a reason.
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_rejection_note_check"
  CHECK ("status" <> 'REJECTED' OR ("decisionNote" IS NOT NULL AND length(trim("decisionNote")) > 0));
ALTER TABLE "AbsenceRequest" ADD CONSTRAINT "AbsenceRequest_rejection_note_check"
  CHECK ("status" <> 'REJECTED' OR ("decisionNote" IS NOT NULL AND length(trim("decisionNote")) > 0));
ALTER TABLE "UnlockRequest" ADD CONSTRAINT "UnlockRequest_rejection_note_check"
  CHECK ("status" <> 'REJECTED' OR ("decisionNote" IS NOT NULL AND length(trim("decisionNote")) > 0));
ALTER TABLE "UnlockRequest" ADD CONSTRAINT "UnlockRequest_reason_check" CHECK (length(trim("reason")) > 0);

-- Approved hours always store the hourly cost and the approval date.
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_approval_check"
  CHECK ("status" <> 'APPROVED' OR ("approvedRateCents" IS NOT NULL AND "decidedAt" IS NOT NULL));

-- Calendar: municipal has month and day; company day has a full date.
ALTER TABLE "CalendarDay" ADD CONSTRAINT "CalendarDay_shape_check" CHECK (
  ("type" = 'MUNICIPAL' AND "month" BETWEEN 1 AND 12 AND "day" BETWEEN 1 AND 31 AND "date" IS NULL)
  OR ("type" = 'COMPANY' AND "date" IS NOT NULL AND "month" IS NULL AND "day" IS NULL)
);
