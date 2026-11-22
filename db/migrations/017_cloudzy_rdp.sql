-- Cloudzy Windows RDP provisioning and encrypted customer credentials.
BEGIN;

ALTER TABLE vf_orders DROP CONSTRAINT IF EXISTS vf_orders_provider_check;
ALTER TABLE vf_orders ADD CONSTRAINT vf_orders_provider_check
  CHECK (provider IN ('herosms', 'voidmob', 'manual', 'peakerr', 'justanotherpanel', 'bitcall', 'grizzlysms', 'fivesim', 'cloudzy'));

ALTER TABLE vf_orders DROP CONSTRAINT IF EXISTS vf_orders_product_type_check;
ALTER TABLE vf_orders ADD CONSTRAINT vf_orders_product_type_check
  CHECK (product_type IN ('sms_otp', 'long_term_number', 'dedicated_number', 'esim', 'mobile_proxy', 'smm_service', 'hlr_lookup', 'rdp_server'));

ALTER TABLE vf_fulfilment_jobs DROP CONSTRAINT IF EXISTS vf_fulfilment_jobs_provider_check;
ALTER TABLE vf_fulfilment_jobs ADD CONSTRAINT vf_fulfilment_jobs_provider_check
  CHECK (provider IN ('voidmob', 'herosms', 'peakerr', 'justanotherpanel', 'bitcall', 'grizzlysms', 'fivesim', 'cloudzy'));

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
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS vf_cloudzy_servers_state_idx
  ON vf_cloudzy_servers(server_state, updated_at DESC);

COMMIT;
