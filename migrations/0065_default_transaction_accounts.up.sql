CREATE TABLE IF NOT EXISTS default_transaction_accounts (
    tenant_id uuid NOT NULL,
    user_id uuid NOT NULL,
    currency_code varchar(3) NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
    account_id uuid NOT NULL,
    PRIMARY KEY (tenant_id, user_id, currency_code),
    FOREIGN KEY (user_id, tenant_id) REFERENCES user_tenants(user_id, tenant_id) ON DELETE CASCADE,
    FOREIGN KEY (tenant_id, account_id) REFERENCES asset_accounts(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS default_transaction_accounts_account_idx ON default_transaction_accounts(tenant_id, account_id);
