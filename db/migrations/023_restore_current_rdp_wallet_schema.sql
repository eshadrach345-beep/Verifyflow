-- Reconcile partially applied RDP and wallet migrations with the live application schema.
-- Safe to run more than once. Does not create payments, credit wallets, or provision servers.
BEGIN;

-- The customer order-history endpoint always joins this table. Older databases
-- that skipped migration 017 fail every GET /api/orders with SQLSTATE 42P01.
CREATE TABLE IF NOT EXISTS vf_cloudzy_servers (
  order_id UUID PRIMARY KEY REFERENCES vf_orders(id) ON DELETE RESTRICT,
  server_id TEXT NOT NULL UNIQUE,
  hostname TEXT NOT NULL,
  region TEXT NOT NULL,
  os_template_id TEXT NOT NULL,
  server_state TEXT NOT NULL DEFAULT 'provisioning',
  ip_address TEXT,
  username TEXT NOT NULL DEFAULT 'Administrator',
  rdp_port INTEGER NOT NULL DEFAULT 3389 CHECK (rdp_port BETWEEN 1 AND 65535),
  password_ciphertext TEXT,
  password_iv TEXT,
  password_auth_tag TEXT,
  password_reset_requested_at TIMESTAMPTZ,
  next_renewal_at TIMESTAMPTZ,
  monthly_retail_price_cents INTEGER,
  auto_renew_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  renewal_charged_for TIMESTAMPTZ,
  renewal_state TEXT NOT NULL DEFAULT 'idle',
  provider_auto_renew BOOLEAN NOT NULL DEFAULT FALSE,
  renewal_last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE vf_cloudzy_servers
  ADD COLUMN IF NOT EXISTS server_id TEXT,
  ADD COLUMN IF NOT EXISTS hostname TEXT,
  ADD COLUMN IF NOT EXISTS region TEXT,
  ADD COLUMN IF NOT EXISTS os_template_id TEXT,
  ADD COLUMN IF NOT EXISTS server_state TEXT NOT NULL DEFAULT 'provisioning',
  ADD COLUMN IF NOT EXISTS ip_address TEXT,
  ADD COLUMN IF NOT EXISTS username TEXT NOT NULL DEFAULT 'Administrator',
  ADD COLUMN IF NOT EXISTS rdp_port INTEGER NOT NULL DEFAULT 3389,
  ADD COLUMN IF NOT EXISTS password_ciphertext TEXT,
  ADD COLUMN IF NOT EXISTS password_iv TEXT,
  ADD COLUMN IF NOT EXISTS password_auth_tag TEXT,
  ADD COLUMN IF NOT EXISTS password_reset_requested_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS next_renewal_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS monthly_retail_price_cents INTEGER,
  ADD COLUMN IF NOT EXISTS auto_renew_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS renewal_charged_for TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS renewal_state TEXT NOT NULL DEFAULT 'idle',
  ADD COLUMN IF NOT EXISTS provider_auto_renew BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS renewal_last_error TEXT,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE vf_cloudzy_servers
  DROP CONSTRAINT IF EXISTS vf_cloudzy_servers_renewal_state_check;
ALTER TABLE vf_cloudzy_servers
  ADD CONSTRAINT vf_cloudzy_servers_renewal_state_check
  CHECK (renewal_state IN ('idle','scheduled','charged','enabled','insufficient_funds','past_due','error'));

CREATE UNIQUE INDEX IF NOT EXISTS vf_cloudzy_servers_server_id_repair_uidx
  ON vf_cloudzy_servers(server_id) WHERE server_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS vf_cloudzy_servers_state_idx
  ON vf_cloudzy_servers(server_state, updated_at DESC);
CREATE INDEX IF NOT EXISTS vf_cloudzy_servers_renewal_due_idx
  ON vf_cloudzy_servers(next_renewal_at)
  WHERE auto_renew_enabled = TRUE AND next_renewal_at IS NOT NULL;

-- Restore the full provider set after older migrations replaced, rather than
-- extended, provider CHECK constraints. This also prevents valid new orders
-- from failing with SQLSTATE 23514.
ALTER TABLE vf_orders DROP CONSTRAINT IF EXISTS vf_orders_provider_check;
ALTER TABLE vf_orders ADD CONSTRAINT vf_orders_provider_check
  CHECK (provider IN ('herosms','voidmob','manual','peakerr','justanotherpanel','bitcall','grizzlysms','fivesim','cloudzy','proxycheap'));

ALTER TABLE vf_orders DROP CONSTRAINT IF EXISTS vf_orders_product_type_check;
ALTER TABLE vf_orders ADD CONSTRAINT vf_orders_product_type_check
  CHECK (product_type IN ('sms_otp','long_term_number','dedicated_number','esim','mobile_proxy','smm_service','hlr_lookup','rdp_server'));

ALTER TABLE vf_fulfilment_jobs DROP CONSTRAINT IF EXISTS vf_fulfilment_jobs_provider_check;
ALTER TABLE vf_fulfilment_jobs ADD CONSTRAINT vf_fulfilment_jobs_provider_check
  CHECK (provider IN ('voidmob','herosms','peakerr','justanotherpanel','bitcall','grizzlysms','fivesim','cloudzy','proxycheap'));

-- Wallet provider constraints must accept both currently supported gateways.
ALTER TABLE vf_wallet_topups
  ADD COLUMN IF NOT EXISTS provider TEXT NOT NULL DEFAULT 'monnify';
ALTER TABLE vf_wallet_topups DROP CONSTRAINT IF EXISTS vf_wallet_topups_provider_check;
ALTER TABLE vf_wallet_topups ADD CONSTRAINT vf_wallet_topups_provider_check
  CHECK (provider IN ('monnify','squad','nowpayments'));
ALTER TABLE vf_wallet_topups DROP CONSTRAINT IF EXISTS vf_wallet_topups_status_check;
ALTER TABLE vf_wallet_topups ADD CONSTRAINT vf_wallet_topups_status_check
  CHECK (status IN ('initiated','pending','paid','failed','expired','reversed','amount_mismatch'));

ALTER TABLE vf_payments
  ADD COLUMN IF NOT EXISTS provider TEXT NOT NULL DEFAULT 'monnify';
ALTER TABLE vf_payments DROP CONSTRAINT IF EXISTS vf_payments_provider_check;
ALTER TABLE vf_payments ADD CONSTRAINT vf_payments_provider_check
  CHECK (provider IN ('monnify','squad','nowpayments'));

ALTER TABLE vf_payment_webhook_events DROP CONSTRAINT IF EXISTS vf_payment_webhook_events_provider_check;
ALTER TABLE vf_payment_webhook_events ADD CONSTRAINT vf_payment_webhook_events_provider_check
  CHECK (provider IN ('monnify','squad','nowpayments'));

ALTER TABLE vf_wallet_transactions DROP CONSTRAINT IF EXISTS vf_wallet_transactions_transaction_type_check;
ALTER TABLE vf_wallet_transactions ADD CONSTRAINT vf_wallet_transactions_transaction_type_check
  CHECK (transaction_type IN ('deposit','purchase','refund','reversal','adjustment','subscription_renewal'));

COMMIT;
