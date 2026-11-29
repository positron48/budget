ALTER TABLE transactions ADD COLUMN IF NOT EXISTS split_version bigint NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS transaction_category_parts (
    tenant_id uuid NOT NULL,
    transaction_id uuid NOT NULL,
    category_id uuid NOT NULL,
    amount_minor bigint NOT NULL CHECK (amount_minor <> 0),
    PRIMARY KEY (tenant_id,transaction_id,category_id),
    FOREIGN KEY (tenant_id,transaction_id) REFERENCES transactions(tenant_id,id) ON DELETE CASCADE,
    FOREIGN KEY (tenant_id,category_id) REFERENCES categories(tenant_id,id)
);
CREATE INDEX IF NOT EXISTS transaction_parts_category ON transaction_category_parts(tenant_id,category_id,transaction_id);
CREATE OR REPLACE VIEW transaction_category_amounts AS
    SELECT t.tenant_id,t.id AS transaction_id,t.category_id,
        (t.amount_numeric*100)::bigint - COALESCE((SELECT SUM(p.amount_minor)::bigint
          FROM transaction_category_parts p WHERE p.tenant_id=t.tenant_id AND p.transaction_id=t.id),0) AS amount_minor
    FROM transactions t
    UNION ALL SELECT tenant_id,transaction_id,category_id,amount_minor FROM transaction_category_parts;
