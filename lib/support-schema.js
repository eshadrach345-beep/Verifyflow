"use strict";
// Same approach as lib/bank-transfer-schema.js: applied on first use in Production only (preview
// deployments share the live database). Mirrors db/migrations/042_support_chat_persistence.sql.
const MIGRATION_VERSION = "042_support_chat_persistence";
const SQL = "-- Support chats stay open until the customer ends them, also after logging out:\n-- a conversation can be found by the browser's support token, and guests can chat.\n-- Applied on first use in Production by lib/support-schema.js (the deploy step does not run migrations).\nALTER TABLE public.vf_support_conversations ALTER COLUMN user_id DROP NOT NULL;\nALTER TABLE public.vf_support_conversations ADD COLUMN IF NOT EXISTS client_token_hash TEXT;\nALTER TABLE public.vf_support_conversations ADD COLUMN IF NOT EXISTS ended_at TIMESTAMPTZ;\nCREATE INDEX IF NOT EXISTS vf_support_conversations_token_idx\n  ON public.vf_support_conversations(client_token_hash) WHERE client_token_hash IS NOT NULL;\n";

let ready = null;

function ensureSupportSchema(db, env = process.env) {
  if (env.VERCEL_ENV !== "production") return Promise.resolve(false);
  if (!ready) {
    ready = (async () => {
      const found = await db.query("SELECT 1 FROM information_schema.columns WHERE table_name='vf_support_conversations' AND column_name='ended_at'");
      if (found.rowCount) return true;
      await db.query(SQL);
      await db.query("INSERT INTO vf_schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING", [MIGRATION_VERSION]).catch(() => {});
      console.info("[support-schema] support chats can now persist across logout");
      return true;
    })().catch(error => {
      ready = null;
      console.error("[support-schema]", error.code || error.message);
      return false;
    });
  }
  return ready;
}

module.exports = { ensureSupportSchema, MIGRATION_VERSION, SQL };
