-- CONCURRENTLY, so the live PlanTier table isn't locked while the index builds.
-- It can't run inside a transaction, so it's the only statement here.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "PlanTier_engineerId_status_idx" ON "PlanTier"("engineerId", "status");
