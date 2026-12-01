"use strict";

// The live deployment's install step does not run db/migrate, so the analytics and referral
// tables are created on first use, in Production only (preview deployments share the live
// database and must never change its schema). Mirrors db/migrations/038_analytics_and_referrals.sql.
const MIGRATION_VERSION = "038_analytics_and_referrals";
const SQL = "-- Traffic analytics and the cash referral program.\n-- Applied automatically by scripts/run-production-migrations.js during Production builds.\nCREATE TABLE IF NOT EXISTS vf_analytics_events (\n  id BIGSERIAL PRIMARY KEY,\n  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),\n  event_type TEXT NOT NULL CHECK (event_type IN ('pageview','click')),\n  visitor_id TEXT NOT NULL,\n  session_id TEXT NOT NULL,\n  user_id UUID,\n  is_landing BOOLEAN NOT NULL DEFAULT FALSE,\n  path TEXT NOT NULL,\n  title TEXT,\n  channel TEXT NOT NULL,\n  source TEXT NOT NULL,\n  medium TEXT,\n  campaign TEXT,\n  referrer_host TEXT,\n  ref_code TEXT,\n  country TEXT,\n  region TEXT,\n  city TEXT,\n  device TEXT,\n  browser TEXT,\n  os TEXT,\n  link_url TEXT,\n  link_text TEXT,\n  link_kind TEXT\n);\nCREATE INDEX IF NOT EXISTS vf_analytics_events_time_idx ON vf_analytics_events (occurred_at DESC);\nCREATE INDEX IF NOT EXISTS vf_analytics_events_visitor_idx ON vf_analytics_events (visitor_id, occurred_at);\n\nCREATE TABLE IF NOT EXISTS vf_user_attribution (\n  user_id UUID PRIMARY KEY REFERENCES vf_users(id) ON DELETE CASCADE,\n  visitor_id TEXT,\n  ref_code TEXT,\n  referrer_user_id UUID REFERENCES vf_users(id) ON DELETE SET NULL,\n  first_channel TEXT,\n  first_source TEXT,\n  first_campaign TEXT,\n  first_landing TEXT,\n  first_seen_at TIMESTAMPTZ,\n  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()\n);\nCREATE INDEX IF NOT EXISTS vf_user_attribution_referrer_idx ON vf_user_attribution (referrer_user_id);\n\nCREATE TABLE IF NOT EXISTS vf_referrers (\n  user_id UUID PRIMARY KEY REFERENCES vf_users(id) ON DELETE CASCADE,\n  code TEXT NOT NULL UNIQUE,\n  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()\n);\n\nCREATE TABLE IF NOT EXISTS vf_referral_commissions (\n  id BIGSERIAL PRIMARY KEY,\n  order_id UUID NOT NULL UNIQUE REFERENCES vf_orders(id) ON DELETE CASCADE,\n  referrer_user_id UUID NOT NULL REFERENCES vf_users(id) ON DELETE CASCADE,\n  referred_user_id UUID NOT NULL REFERENCES vf_users(id) ON DELETE CASCADE,\n  order_value_cents INTEGER NOT NULL CHECK (order_value_cents >= 0),\n  commission_cents INTEGER NOT NULL CHECK (commission_cents >= 0),\n  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','void')),\n  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),\n  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()\n);\nCREATE INDEX IF NOT EXISTS vf_referral_commissions_referrer_idx ON vf_referral_commissions (referrer_user_id, created_at DESC);\n\nCREATE TABLE IF NOT EXISTS vf_referral_payouts (\n  id BIGSERIAL PRIMARY KEY,\n  referrer_user_id UUID NOT NULL REFERENCES vf_users(id) ON DELETE CASCADE,\n  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),\n  method TEXT NOT NULL CHECK (method IN ('bank','usdt')),\n  details JSONB NOT NULL DEFAULT '{}'::jsonb,\n  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','paid','rejected')),\n  admin_note TEXT,\n  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),\n  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),\n  paid_at TIMESTAMPTZ\n);\nCREATE INDEX IF NOT EXISTS vf_referral_payouts_referrer_idx ON vf_referral_payouts (referrer_user_id, created_at DESC);\nCREATE UNIQUE INDEX IF NOT EXISTS vf_referral_payouts_one_open_idx ON vf_referral_payouts (referrer_user_id) WHERE status = 'requested';\n";

let ready = null;

function ensureGrowthSchema(db) {
  if (process.env.VERCEL_ENV !== "production") return Promise.resolve(false);
  if (!ready) {
    ready = (async () => {
      const found = await db.query("SELECT to_regclass('public.vf_referral_payouts') AS t");
      if (found.rows?.[0]?.t) return true;
      await db.query(SQL);
      await db.query("INSERT INTO vf_schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING", [MIGRATION_VERSION]).catch(() => {});
      console.info("[growth-schema] created analytics and referral tables");
      return true;
    })().catch(error => {
      ready = null;
      console.error("[growth-schema]", error.code || error.message);
      return false;
    });
  }
  return ready;
}

module.exports = { ensureGrowthSchema, SQL, MIGRATION_VERSION };
