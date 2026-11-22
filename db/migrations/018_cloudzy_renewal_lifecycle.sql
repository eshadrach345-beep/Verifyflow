-- One-period-at-a-time Cloudzy renewal controls, backed by the VerifyFlow wallet ledger.
BEGIN;

ALTER TABLE vf_wallet_transactions DROP CONSTRAINT IF EXISTS vf_wallet_transactions_transaction_type_check;
ALTER TABLE vf_wallet_transactions ADD CONSTRAINT vf_wallet_transactions_transaction_type_check
  CHECK (transaction_type IN ('deposit','purchase','refund','reversal','adjustment','subscription_renewal'));

ALTER TABLE vf_cloudzy_servers
  ADD COLUMN IF NOT EXISTS next_renewal_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS monthly_retail_price_cents INTEGER,
  ADD COLUMN IF NOT EXISTS auto_renew_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS renewal_charged_for TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS renewal_state TEXT NOT NULL DEFAULT 'idle',
  ADD COLUMN IF NOT EXISTS provider_auto_renew BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS renewal_last_error TEXT;

ALTER TABLE vf_cloudzy_servers DROP CONSTRAINT IF EXISTS vf_cloudzy_servers_renewal_state_check;
ALTER TABLE vf_cloudzy_servers ADD CONSTRAINT vf_cloudzy_servers_renewal_state_check
  CHECK (renewal_state IN ('idle','scheduled','charged','enabled','insufficient_funds','past_due','error'));

CREATE INDEX IF NOT EXISTS vf_cloudzy_servers_renewal_due_idx
  ON vf_cloudzy_servers(next_renewal_at)
  WHERE auto_renew_enabled = TRUE AND next_renewal_at IS NOT NULL;

COMMIT;
