-- Add hot-path indexes for public timeline, auth sessions, and curator revision queries
CREATE INDEX "Account_userId_idx" ON "Account"("userId");
CREATE INDEX "Session_userId_idx" ON "Session"("userId");
CREATE INDEX "RewardDefinition_expectedAt_idx" ON "RewardDefinition"("expectedAt");
CREATE INDEX "EventDateEvidence_eventId_sourceRegion_idx" ON "EventDateEvidence"("eventId", "sourceRegion");
CREATE INDEX "CuratorChange_targetKind_action_idx" ON "CuratorChange"("targetKind", "action");
CREATE INDEX "Banner_endsAt_idx" ON "Banner"("endsAt");
CREATE INDEX "Banner_hidden_startsAt_idx" ON "Banner"("hidden", "startsAt");

-- Enforce FORCE ROW LEVEL SECURITY on date overlay tables to match all other tables
ALTER TABLE "EventDateOverlay" FORCE ROW LEVEL SECURITY;
ALTER TABLE "BannerDateOverlay" FORCE ROW LEVEL SECURITY;
ALTER TABLE "RewardDateOverlay" FORCE ROW LEVEL SECURITY;
