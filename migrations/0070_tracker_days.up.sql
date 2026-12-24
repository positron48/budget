-- Disposable read models. A counter belongs to the first affected civil day.
-- Summing through D invalidates D and its successors, even for corrections
-- committed concurrently or for an observation deleted and then recreated.
CREATE TABLE IF NOT EXISTS investment_tracker_versions (
 tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 dirty_day date NOT NULL,
 revision bigint NOT NULL,
 PRIMARY KEY (tenant_id,dirty_day)
);
CREATE TABLE IF NOT EXISTS investment_tracker_days (
 tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 actor_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 scope_key text NOT NULL,
 day date NOT NULL,
 revision bigint NOT NULL,
 payload bytea NOT NULL,
 computed_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (tenant_id,actor_id,scope_key,day)
);
CREATE INDEX IF NOT EXISTS tracker_days_age ON investment_tracker_days(computed_at);
CREATE TABLE IF NOT EXISTS investment_tracker_views (
 tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 actor_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 view_key text NOT NULL,
 request bytea NOT NULL CHECK(octet_length(request)<=65536),
 requested_at timestamptz NOT NULL DEFAULT now(),
 due_at timestamptz NOT NULL DEFAULT now(),
 attempts integer NOT NULL DEFAULT 0,
 PRIMARY KEY (tenant_id,actor_id,view_key)
);
CREATE INDEX IF NOT EXISTS tracker_views_due ON investment_tracker_views(due_at);

-- Transition tables keep imports bounded to one counter write per affected
-- date per statement. Capture both sides of edits. Last trades never affect
-- completed daily candles. Journal legs are derived in the operation write.
CREATE OR REPLACE FUNCTION bump_tracker_days() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 source_rows text;
 day_expr text := '''-infinity''::date';
 predicate text := 'true';
BEGIN
 source_rows := CASE TG_OP WHEN 'INSERT' THEN 'SELECT * FROM added'
   WHEN 'DELETE' THEN 'SELECT * FROM removed'
   ELSE 'SELECT * FROM removed UNION ALL SELECT * FROM added' END;
 -- Source setup can be repeated on every feed poll.
 IF TG_OP='UPDATE' AND TG_TABLE_NAME='market_data_sources' THEN
   source_rows := '(SELECT * FROM removed EXCEPT SELECT * FROM added) UNION ALL (SELECT * FROM added EXCEPT SELECT * FROM removed)';
 END IF;
 CASE TG_TABLE_NAME
 WHEN 'market_provider_observations' THEN
   predicate := 'x.kind=''daily_candle'' AND x.source_kind=''exchange''';
   day_expr := '(x.observed_at AT TIME ZONE ''UTC'')::date + 1';
 WHEN 'investment_fx_points' THEN
   day_expr := '(x.effective_at AT TIME ZONE ''Europe/Moscow'')::date';
 WHEN 'investment_fx_point_revisions' THEN
   day_expr := 'coalesce(((x.data->>''At'')::timestamptz AT TIME ZONE ''Europe/Moscow'')::date,''-infinity''::date)';
 WHEN 'investment_operations' THEN
   day_expr := '(least(x.occurred_at,nullif(x.data#>>''{TradeFinancials,Fee,At}'',''0001-01-01T00:00:00Z'')::timestamptz) AT TIME ZONE ''Europe/Moscow'')::date';
 WHEN 'market_bond_snapshots' THEN
   -- Intraday T-Invest bond metadata is independent of native MOEX history.
   predicate := 'EXISTS (SELECT 1 FROM investment_market_mappings m CROSS JOIN LATERAL
     jsonb_array_elements(CASE WHEN jsonb_array_length(coalesce(nullif(m.data->''HistoricalPeriods'',''null''),''[]''))>0
     THEN m.data->''HistoricalPeriods'' ELSE coalesce(nullif(m.data->''Periods'',''null''),''[]'') END) p
     WHERE m.tenant_id=x.tenant_id AND p->>''InstrumentID''=x.instrument_id::text
       AND p->>''Provider''=x.provider AND p->>''AccessScope''=x.access_scope)';
   day_expr := '(x.from_at AT TIME ZONE ''UTC'')::date';
 ELSE NULL;
 END CASE;
 EXECUTE format('INSERT INTO investment_tracker_versions(tenant_id,dirty_day,revision)
   SELECT DISTINCT x.tenant_id,%s,1 FROM (%s) x WHERE %s ORDER BY 1,2
   ON CONFLICT(tenant_id,dirty_day) DO UPDATE SET revision=investment_tracker_versions.revision+1',
   day_expr, source_rows, predicate);
 RETURN NULL;
END $$;
DO $$
DECLARE tab text; op text; refs text;
BEGIN
 FOREACH tab IN ARRAY ARRAY['investment_operations','investment_market_mappings','investment_groups',
 'investment_import_ledger_bindings','investment_import_rows','investment_source_links',
 'investment_fx_policies','investment_fx_policy_revisions','investment_fx_points','investment_fx_point_revisions',
 'market_data_sources','market_provider_observations','market_bond_snapshots'] LOOP
   FOREACH op IN ARRAY ARRAY['insert','update','delete'] LOOP
     refs := CASE op WHEN 'insert' THEN 'NEW TABLE AS added' WHEN 'delete' THEN 'OLD TABLE AS removed'
             ELSE 'OLD TABLE AS removed NEW TABLE AS added' END;
     EXECUTE format('DROP TRIGGER IF EXISTS tracker_days_%s ON %I',op,tab);
     EXECUTE format('CREATE TRIGGER tracker_days_%s AFTER %s ON %I REFERENCING %s FOR EACH STATEMENT EXECUTE FUNCTION bump_tracker_days()',op,op,tab,refs);
   END LOOP;
 END LOOP;
END $$;
