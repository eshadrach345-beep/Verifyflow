-- Traffic analytics and the cash referral program.
-- Applied automatically by scripts/run-production-migrations.js during Production builds.
CREATE TABLE IF NOT EXISTS vf_analytics_events (
  id BIGSERIAL PRIMARY KEY,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  event_type TEXT NOT NULL CHECK (event_type IN ('pageview','click')),
  visitor_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  user_id UUID,
  is_landing BOOLEAN NOT NULL DEFAULT FALSE,
  path TEXT NOT NULL,
  title TEXT,
  channel TEXT NOT NULL,
  source TEXT NOT NULL,
  medium TEXT,
  campaign TEXT,
  referrer_host TEXT,
  ref_code TEXT,
  country TEXT,
  region TEXT,
  city TEXT,
  device TEXT,
  browser TEXT,
  os TEXT,
  link_url TEXT,
  link_text TEXT,
  link_kind TEXT
);
CREATE INDEX IF NOT EXISTS vf_analytics_events_time_idx ON vf_analytics_events (occurred_at DESC);
CREATE INDEX IF NOT EXISTS vf_analytics_events_visitor_idx ON vf_analytics_events (visitor_id, occurred_at);

CREATE TABLE IF NOT EXISTS vf_user_attribution (
  user_id UUID PRIMARY KEY REFERENCES vf_users(id) ON DELETE CASCADE,
  visitor_id TEXT,
  ref_code TEXT,
  referrer_user_id UUID REFERENCES vf_users(id) ON DELETE SET NULL,
  first_channel TEXT,
  first_source TEXT,
  first_campaign TEXT,
  first_landing TEXT,
  first_seen_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS vf_user_attribution_referrer_idx ON vf_user_attribution (referrer_user_id);

CREATE TABLE IF NOT EXISTS vf_referrers (
  user_id UUID PRIMARY KEY REFERENCES vf_users(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vf_referral_commissions (
  id BIGSERIAL PRIMARY KEY,
  order_id UUID NOT NULL UNIQUE REFERENCES vf_orders(id) ON DELETE CASCADE,
  referrer_user_id UUID NOT NULL REFERENCES vf_users(id) ON DELETE CASCADE,
  referred_user_id UUID NOT NULL REFERENCES vf_users(id) ON DELETE CASCADE,
  order_value_cents INTEGER NOT NULL CHECK (order_value_cents >= 0),
  commission_cents INTEGER NOT NULL CHECK (commission_cents >= 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','void')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS vf_referral_commissions_referrer_idx ON vf_referral_commissions (referrer_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS vf_referral_payouts (
  id BIGSERIAL PRIMARY KEY,
  referrer_user_id UUID NOT NULL REFERENCES vf_users(id) ON DELETE CASCADE,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  method TEXT NOT NULL CHECK (method IN ('bank','usdt')),
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','paid','rejected')),
  admin_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  paid_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS vf_referral_payouts_referrer_idx ON vf_referral_payouts (referrer_user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS vf_referral_payouts_one_open_idx ON vf_referral_payouts (referrer_user_id) WHERE status = 'requested';
