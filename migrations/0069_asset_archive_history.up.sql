CREATE TABLE IF NOT EXISTS asset_archive_history (
    account_id UUID NOT NULL REFERENCES asset_accounts(id) ON DELETE CASCADE,
    changed_at TIMESTAMPTZ NOT NULL,
    account_version BIGINT NOT NULL,
    archived BOOLEAN NOT NULL,
    PRIMARY KEY (account_id, changed_at, account_version)
);

CREATE OR REPLACE FUNCTION record_asset_archive_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO asset_archive_history (account_id, changed_at, account_version, archived)
    VALUES (NEW.id, clock_timestamp(), NEW.version, NEW.archived);
    RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER record_asset_archive_change
AFTER UPDATE OF archived ON asset_accounts
FOR EACH ROW WHEN (OLD.archived IS DISTINCT FROM NEW.archived)
EXECUTE FUNCTION record_asset_archive_change();

-- Earlier archive dates were not recorded. Retain the prior balances and
-- observe the existing archived state from the migration onward.
INSERT INTO asset_archive_history (account_id, changed_at, account_version, archived)
SELECT a.id, statement_timestamp(), a.version, true
FROM asset_accounts a
WHERE a.archived
  AND NOT EXISTS (SELECT 1 FROM asset_archive_history h WHERE h.account_id = a.id);
