ALTER TABLE transactions ADD COLUMN IF NOT EXISTS refund_of UUID;
DO $$ BEGIN
    IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='transactions'::regclass AND conname='transactions_refund_purchase') THEN
        ALTER TABLE transactions ADD CONSTRAINT transactions_refund_purchase
            FOREIGN KEY(tenant_id,refund_of) REFERENCES transactions(tenant_id,id);
    END IF;
    IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='transactions'::regclass AND conname='transactions_refund_amount') THEN
        ALTER TABLE transactions ADD CONSTRAINT transactions_refund_amount
            CHECK (refund_of IS NULL OR (type='expense' AND amount_numeric<0 AND id<>refund_of));
    END IF;
END $$;
CREATE INDEX IF NOT EXISTS transactions_refunds_by_purchase ON transactions(tenant_id,refund_of) WHERE refund_of IS NOT NULL;
