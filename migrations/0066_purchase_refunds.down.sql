DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM transactions WHERE refund_of IS NOT NULL) THEN
        RAISE EXCEPTION 'Purchase refunds exist';
    END IF;
END $$;
ALTER TABLE transactions DROP COLUMN refund_of;
