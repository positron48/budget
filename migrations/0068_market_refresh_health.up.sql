CREATE INDEX IF NOT EXISTS market_data_jobs_refresh_health
 ON market_data_jobs(tenant_id,provider,access_scope,instrument_id,kind,finished_at DESC,id DESC)
 INCLUDE(status)
 WHERE priority IN (0,10,15) AND status IN ('ready','error') AND finished_at IS NOT NULL;
