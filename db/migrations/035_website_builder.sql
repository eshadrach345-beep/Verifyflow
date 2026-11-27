-- Website Builder: user-owned projects, AI credit accounting and wallet-funded 30-day plans.
-- All access is performed by the trusted server-side PostgreSQL connection.

CREATE TABLE IF NOT EXISTS vf_website_builder_projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES vf_users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  business_name TEXT NOT NULL CHECK (char_length(business_name) BETWEEN 1 AND 100),
  business_type TEXT NOT NULL CHECK (char_length(business_type) BETWEEN 2 AND 80),
  business_description TEXT NOT NULL DEFAULT '' CHECK (char_length(business_description) <= 2000),
  design_style TEXT NOT NULL DEFAULT 'modern' CHECK (design_style IN ('modern','minimal','bold','elegant','playful','professional')),
  site_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  published_site_data JSONB,
  publish_slug TEXT UNIQUE,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS vf_website_builder_projects_user_idx
  ON vf_website_builder_projects(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS vf_website_builder_projects_published_idx
  ON vf_website_builder_projects(publish_slug) WHERE published_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS vf_website_builder_credit_accounts (
  user_id UUID PRIMARY KEY REFERENCES vf_users(id) ON DELETE CASCADE,
  free_credits_remaining INTEGER NOT NULL DEFAULT 25 CHECK (free_credits_remaining >= 0),
  paid_credits_remaining INTEGER NOT NULL DEFAULT 0 CHECK (paid_credits_remaining >= 0),
  paid_credits_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vf_website_builder_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES vf_users(id) ON DELETE CASCADE,
  plan_code TEXT NOT NULL CHECK (plan_code IN ('starter','pro','business')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','expired','cancelled')),
  price_minor INTEGER NOT NULL CHECK (price_minor > 0),
  currency CHAR(3) NOT NULL DEFAULT 'USD' CHECK (currency = 'USD'),
  starts_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ends_at TIMESTAMPTZ NOT NULL,
  auto_renew BOOLEAN NOT NULL DEFAULT FALSE,
  payment_reference TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS vf_website_builder_subscriptions_user_idx
  ON vf_website_builder_subscriptions(user_id, ends_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS vf_website_builder_one_active_subscription_idx
  ON vf_website_builder_subscriptions(user_id) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS vf_website_builder_usage (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES vf_users(id) ON DELETE CASCADE,
  project_id UUID REFERENCES vf_website_builder_projects(id) ON DELETE SET NULL,
  idempotency_key TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('generate_website','rewrite_section')),
  credits_used INTEGER NOT NULL CHECK (credits_used > 0),
  credit_source TEXT NOT NULL CHECK (credit_source IN ('free','paid','mixed')),
  free_credits_used INTEGER NOT NULL DEFAULT 0 CHECK (free_credits_used >= 0),
  paid_credits_used INTEGER NOT NULL DEFAULT 0 CHECK (paid_credits_used >= 0),
  status TEXT NOT NULL DEFAULT 'processing' CHECK (status IN ('processing','completed','failed')),
  model TEXT,
  result_json JSONB,
  error_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  CONSTRAINT vf_website_builder_usage_idempotency_uq UNIQUE (user_id, idempotency_key),
  CONSTRAINT vf_website_builder_usage_credit_split CHECK (credits_used = free_credits_used + paid_credits_used),
  CONSTRAINT vf_website_builder_usage_credit_source CHECK (
    (credit_source = 'free' AND free_credits_used > 0 AND paid_credits_used = 0) OR
    (credit_source = 'paid' AND paid_credits_used > 0 AND free_credits_used = 0) OR
    (credit_source = 'mixed' AND free_credits_used > 0 AND paid_credits_used > 0)
  )
);
CREATE INDEX IF NOT EXISTS vf_website_builder_usage_user_idx
  ON vf_website_builder_usage(user_id, created_at DESC);

ALTER TABLE vf_website_builder_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE vf_website_builder_credit_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE vf_website_builder_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE vf_website_builder_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE vf_website_builder_projects,
  vf_website_builder_credit_accounts, vf_website_builder_subscriptions,
  vf_website_builder_usage FROM PUBLIC, anon, authenticated;
