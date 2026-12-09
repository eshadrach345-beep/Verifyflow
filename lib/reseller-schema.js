"use strict";
// Same approach as lib/support-schema.js: applied on first use in Production only.
// Mirrors db/migrations/043_reseller_api.sql.
const MIGRATION_VERSION = "043_reseller_api";
const SQL = "-- Reseller API (standard SMM panel \"API v2\"): per-user API keys and short numeric IDs for services and orders.\n-- Applied on first use in Production by lib/reseller-schema.js.\nCREATE TABLE IF NOT EXISTS public.vf_api_keys (\n  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),\n  user_id UUID NOT NULL REFERENCES public.vf_users(id) ON DELETE CASCADE,\n  key_hash TEXT NOT NULL UNIQUE,\n  key_hint TEXT NOT NULL,\n  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),\n  last_used_at TIMESTAMPTZ,\n  revoked_at TIMESTAMPTZ\n);\nCREATE INDEX IF NOT EXISTS vf_api_keys_user_idx ON public.vf_api_keys(user_id) WHERE revoked_at IS NULL;\nALTER TABLE public.vf_smm_products ADD COLUMN IF NOT EXISTS public_id BIGSERIAL;\nCREATE UNIQUE INDEX IF NOT EXISTS vf_smm_products_public_id_idx ON public.vf_smm_products(public_id);\nALTER TABLE public.vf_orders ADD COLUMN IF NOT EXISTS public_id BIGSERIAL;\nCREATE UNIQUE INDEX IF NOT EXISTS vf_orders_public_id_idx ON public.vf_orders(public_id);\n";
let ready = null;
function ensureResellerSchema(db, env = process.env) {
  if (env.VERCEL_ENV !== "production") return Promise.resolve(false);
  if (!ready) {
    ready = (async () => {
      const found = await db.query("SELECT 1 FROM information_schema.columns WHERE table_name='vf_orders' AND column_name='public_id'");
      const keys = await db.query("SELECT to_regclass('public.vf_api_keys') AS t");
      if (found.rowCount && keys.rows[0]?.t) return true;
      await db.query(SQL);
      await db.query("INSERT INTO vf_schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING", [MIGRATION_VERSION]).catch(() => {});
      return true;
    })().catch(error => { ready = null; console.error("[reseller-schema]", error.code || error.message); return false; });
  }
  return ready;
}
module.exports = { ensureResellerSchema, SQL, MIGRATION_VERSION };
