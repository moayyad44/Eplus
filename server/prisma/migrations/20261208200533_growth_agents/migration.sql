-- CreateEnum
CREATE TYPE "GrowthConvMode" AS ENUM ('AGENT', 'HUMAN');

-- CreateEnum
CREATE TYPE "GrowthProposalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "growth_conversations" (
    "id" TEXT NOT NULL,
    "engineId" TEXT NOT NULL,
    "leadId" TEXT,
    "channel" "GrowthChannel" NOT NULL,
    "externalId" TEXT NOT NULL,
    "displayName" TEXT,
    "mode" "GrowthConvMode" NOT NULL DEFAULT 'AGENT',
    "lastInboundAt" TIMESTAMP(3),
    "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "preview" TEXT,
    "unread" INTEGER NOT NULL DEFAULT 0,
    "needsAttention" BOOLEAN NOT NULL DEFAULT false,
    "urgent" BOOLEAN NOT NULL DEFAULT false,
    "attentionReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "growth_conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "growth_messages" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "engineId" TEXT,
    "direction" TEXT NOT NULL,
    "author" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'text',
    "body" TEXT,
    "meta" JSONB,
    "status" TEXT,
    "userId" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "growth_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "growth_calls" (
    "id" TEXT NOT NULL,
    "engineId" TEXT NOT NULL,
    "leadId" TEXT,
    "caller" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "durationSec" INTEGER NOT NULL DEFAULT 0,
    "summary" TEXT,
    "successful" TEXT,
    "transcript" JSONB,
    "costUsd" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "growth_calls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "growth_usage" (
    "day" DATE NOT NULL,
    "agent" TEXT NOT NULL,
    "costUsd" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "cacheRead" INTEGER NOT NULL DEFAULT 0,
    "calls" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "growth_usage_pkey" PRIMARY KEY ("day","agent")
);

-- CreateTable
CREATE TABLE "growth_event_log" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "processedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "growth_event_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "growth_availability" (
    "id" TEXT NOT NULL,
    "growthServiceId" TEXT NOT NULL,
    "doctorId" TEXT NOT NULL,
    "weekday" INTEGER NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "slotMinutes" INTEGER NOT NULL DEFAULT 30,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "growth_availability_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "growth_ad_spend" (
    "id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "channel" "GrowthChannel",
    "platform" TEXT NOT NULL,
    "campaign" TEXT,
    "amount" DECIMAL(12,3) NOT NULL,
    "notes" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "growth_ad_spend_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "growth_reports" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "periodFrom" TIMESTAMP(3) NOT NULL,
    "periodTo" TIMESTAMP(3) NOT NULL,
    "metrics" JSONB NOT NULL,
    "status" TEXT NOT NULL,
    "summary" TEXT,
    "insights" JSONB,
    "model" TEXT,
    "costUsd" DECIMAL(12,6),
    "error" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "growth_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "growth_proposals" (
    "id" TEXT NOT NULL,
    "reportId" TEXT,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "rationale" TEXT NOT NULL,
    "expectedImpact" TEXT,
    "content" TEXT,
    "status" "GrowthProposalStatus" NOT NULL DEFAULT 'PENDING',
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "knowledgeId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "growth_proposals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "growth_cmo_messages" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "costUsd" DECIMAL(12,6),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "growth_cmo_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "growth_conversations_engineId_key" ON "growth_conversations"("engineId");

-- CreateIndex
CREATE INDEX "growth_conversations_lastMessageAt_idx" ON "growth_conversations"("lastMessageAt");

-- CreateIndex
CREATE INDEX "growth_conversations_leadId_idx" ON "growth_conversations"("leadId");

-- CreateIndex
CREATE INDEX "growth_conversations_needsAttention_idx" ON "growth_conversations"("needsAttention");

-- CreateIndex
CREATE UNIQUE INDEX "growth_conversations_channel_externalId_key" ON "growth_conversations"("channel", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "growth_messages_engineId_key" ON "growth_messages"("engineId");

-- CreateIndex
CREATE INDEX "growth_messages_conversationId_at_idx" ON "growth_messages"("conversationId", "at");

-- CreateIndex
CREATE INDEX "growth_messages_at_idx" ON "growth_messages"("at");

-- CreateIndex
CREATE UNIQUE INDEX "growth_calls_engineId_key" ON "growth_calls"("engineId");

-- CreateIndex
CREATE INDEX "growth_calls_startedAt_idx" ON "growth_calls"("startedAt");

-- CreateIndex
CREATE INDEX "growth_calls_leadId_idx" ON "growth_calls"("leadId");

-- CreateIndex
CREATE INDEX "growth_event_log_processedAt_idx" ON "growth_event_log"("processedAt");

-- CreateIndex
CREATE INDEX "growth_availability_growthServiceId_idx" ON "growth_availability"("growthServiceId");

-- CreateIndex
CREATE INDEX "growth_availability_doctorId_idx" ON "growth_availability"("doctorId");

-- CreateIndex
CREATE INDEX "growth_ad_spend_date_idx" ON "growth_ad_spend"("date");

-- CreateIndex
CREATE INDEX "growth_reports_kind_periodFrom_idx" ON "growth_reports"("kind", "periodFrom");

-- CreateIndex
CREATE INDEX "growth_proposals_status_createdAt_idx" ON "growth_proposals"("status", "createdAt");

-- CreateIndex
CREATE INDEX "growth_cmo_messages_userId_createdAt_idx" ON "growth_cmo_messages"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "growth_conversations" ADD CONSTRAINT "growth_conversations_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "growth_leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "growth_messages" ADD CONSTRAINT "growth_messages_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "growth_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "growth_calls" ADD CONSTRAINT "growth_calls_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "growth_leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "growth_availability" ADD CONSTRAINT "growth_availability_growthServiceId_fkey" FOREIGN KEY ("growthServiceId") REFERENCES "growth_services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "growth_availability" ADD CONSTRAINT "growth_availability_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "growth_proposals" ADD CONSTRAINT "growth_proposals_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "growth_reports"("id") ON DELETE SET NULL ON UPDATE CASCADE;
