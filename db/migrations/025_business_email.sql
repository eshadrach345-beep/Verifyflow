-- Extend the existing supplier/product constraints without changing other providers.
ALTER TABLE vf_orders DROP CONSTRAINT IF EXISTS vf_orders_provider_check;
ALTER TABLE vf_orders ADD CONSTRAINT vf_orders_provider_check
  CHECK (provider IN ('herosms','voidmob','manual','peakerr','justanotherpanel','bitcall','grizzlysms','fivesim','cloudzy','proxycheap','namesilo','openprovider'));

ALTER TABLE vf_orders DROP CONSTRAINT IF EXISTS vf_orders_product_type_check;
ALTER TABLE vf_orders ADD CONSTRAINT vf_orders_product_type_check
  CHECK (product_type IN ('sms_otp','long_term_number','dedicated_number','esim','mobile_proxy','smm_service','hlr_lookup','rdp_server','domain_registration','business_email'));

ALTER TABLE vf_fulfilment_jobs DROP CONSTRAINT IF EXISTS vf_fulfilment_jobs_provider_check;
ALTER TABLE vf_fulfilment_jobs ADD CONSTRAINT vf_fulfilment_jobs_provider_check
  CHECK (provider IN ('voidmob','herosms','peakerr','justanotherpanel','bitcall','grizzlysms','fivesim','cloudzy','proxycheap','openprovider'));

-- Business Email subscriptions and per-mailbox credentials.
CREATE TABLE IF NOT EXISTS vf_business_email_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL UNIQUE REFERENCES vf_orders(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES vf_users(id) ON DELETE RESTRICT,
  domain_order_id UUID NOT NULL REFERENCES vf_orders(id) ON DELETE RESTRICT,
  domain TEXT NOT NULL,
  domain_name TEXT NOT NULL,
  domain_extension TEXT NOT NULL,
  mailbox_quantity INTEGER NOT NULL CHECK (mailbox_quantity BETWEEN 1 AND 10),
  period_months INTEGER NOT NULL DEFAULT 1 CHECK (period_months BETWEEN 1 AND 12),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','provisioning','dns_pending','active','manual_review','failed')),
  domain_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (domain_status IN ('pending','created','existing','unknown')),
  seats_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (seats_status IN ('pending','submitting','ordered','unknown','failed')),
  dns_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (dns_status IN ('pending','propagating','active','manual_review')),
  seat_order_id TEXT,
  seat_quota INTEGER,
  seat_expires_at TIMESTAMPTZ,
  dkim_records JSONB NOT NULL DEFAULT '[]'::jsonb,
  last_error_code TEXT,
  last_error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS vf_business_email_subscriptions_user_idx
  ON vf_business_email_subscriptions(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS vf_business_email_subscriptions_domain_idx
  ON vf_business_email_subscriptions(domain);

CREATE TABLE IF NOT EXISTS vf_business_email_mailboxes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id UUID NOT NULL REFERENCES vf_business_email_subscriptions(id) ON DELETE RESTRICT,
  order_id UUID NOT NULL REFERENCES vf_orders(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES vf_users(id) ON DELETE RESTRICT,
  domain TEXT NOT NULL,
  local_part TEXT NOT NULL,
  email_address TEXT NOT NULL,
  display_name TEXT NOT NULL,
  password_ciphertext TEXT NOT NULL,
  password_iv TEXT NOT NULL,
  password_auth_tag TEXT NOT NULL,
  provider_order_id TEXT,
  quota_mb INTEGER,
  expires_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','assigning','active','unknown','failed')),
  supplier_response JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_error_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT vf_business_email_mailbox_local_unique UNIQUE (subscription_id, local_part),
  CONSTRAINT vf_business_email_mailbox_address_unique UNIQUE (order_id, email_address)
);

CREATE INDEX IF NOT EXISTS vf_business_email_mailboxes_user_idx
  ON vf_business_email_mailboxes(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS vf_business_email_mailboxes_order_idx
  ON vf_business_email_mailboxes(order_id);
-- A mailbox address can belong to only one subscription on the same domain.
CREATE UNIQUE INDEX IF NOT EXISTS vf_business_email_domain_address_uq
  ON vf_business_email_mailboxes(domain, email_address);

-- Mailbox records contain encrypted customer credentials and must never be
-- reachable through the Supabase Data API. VerifyFlow accesses these tables
-- only from its trusted server-side PostgreSQL connection.
ALTER TABLE public.vf_business_email_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vf_business_email_mailboxes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.vf_business_email_subscriptions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.vf_business_email_mailboxes FROM PUBLIC, anon, authenticated;
