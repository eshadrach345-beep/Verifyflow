-- Record internal wallet debits as a first-class, verified payment provider.
-- Keep all existing provider values valid for historical orders and current top-ups.
ALTER TABLE vf_payments DROP CONSTRAINT IF EXISTS vf_payments_provider_check;
ALTER TABLE vf_payments ADD CONSTRAINT vf_payments_provider_check
  CHECK (provider IN ('monnify', 'squad', 'nowpayments', 'wallet'));
