-- statements: 4, in the subset: 4
CREATE TABLE ledger (id bigint PRIMARY KEY, amount numeric);
COMMENT ON TABLE ledger IS 'Money in and out.';
COMMENT ON COLUMN ledger.amount IS 'Cents, it''s signed.';
COMMENT ON CONSTRAINT ledger_pkey ON ledger IS 'The key';
