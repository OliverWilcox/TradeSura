-- CONCURRENTLY, so the live Plan table isn't locked while the index builds.
-- It can't run inside a transaction, so it's the only statement here.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "Plan_engineerId_status_idx" ON "Plan"("engineerId", "status");
