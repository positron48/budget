DO $$ BEGIN
    IF EXISTS (SELECT FROM transaction_category_parts) THEN RAISE EXCEPTION 'Transaction category splits exist'; END IF;
END $$;
DROP VIEW transaction_category_amounts;
DROP TABLE transaction_category_parts;
ALTER TABLE transactions DROP COLUMN split_version;
