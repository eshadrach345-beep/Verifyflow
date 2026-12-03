"use strict";
// Same approach as lib/flutterwave-schema.js: the live deploy does not run db/migrate, so the provider
// constraints that allow 'zenithpay' are updated on first use, in Production only (preview deployments share
// the live database and must never change its schema). Mirrors db/migrations/040_zenithpay_payment_provider.sql;
// scripts/test-zenithpay.js checks that the inline SQL matches the migration file.
const MIGRATION_VERSION = "040_zenithpay_payment_provider";
const SQL = "-- ZenithPay (bank transfer) becomes a wallet top-up provider next to Squad, NOWPayments and Flutterwave.\n-- Applied on first use in Production by lib/zenithpay-schema.js (the deploy step does not run migrations).\n-- 'monnify' stays allowed so historical rows can never block the constraint change.\nALTER TABLE public.vf_wallet_topups DROP CONSTRAINT IF EXISTS vf_wallet_topups_provider_check;\nALTER TABLE public.vf_wallet_topups\n  ADD CONSTRAINT vf_wallet_topups_provider_check\n  CHECK (provider IN ('monnify', 'squad', 'nowpayments', 'flutterwave', 'zenithpay'));\n\nALTER TABLE public.vf_payment_webhook_events DROP CONSTRAINT IF EXISTS vf_payment_webhook_events_provider_check;\nALTER TABLE public.vf_payment_webhook_events\n  ADD CONSTRAINT vf_payment_webhook_events_provider_check\n  CHECK (provider IN ('monnify', 'squad', 'nowpayments', 'flutterwave', 'zenithpay'));\n";

let ready = null;

function ensureZenithpaySchema(db, env = process.env) {
  if (env.VERCEL_ENV !== "production") return Promise.resolve(false);
  if (!ready) {
    ready = (async () => {
      const found = await db.query(
        "SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname IN ('vf_wallet_topups_provider_check','vf_payment_webhook_events_provider_check')"
      );
      const defs = (found.rows || []).map(row => String(row.def || ""));
      if (defs.length === 2 && defs.every(def => def.includes("zenithpay"))) return true;
      // One multi-statement query runs as a single implicit transaction, so both constraints change together.
      await db.query(SQL);
      await db.query("INSERT INTO vf_schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING", [MIGRATION_VERSION]).catch(() => {});
      console.info("[zenithpay-schema] payment provider constraints now allow zenithpay");
      return true;
    })().catch(error => {
      ready = null;
      console.error("[zenithpay-schema]", error.code || error.message);
      return false;
    });
  }
  return ready;
}

module.exports = { ensureZenithpaySchema, MIGRATION_VERSION, SQL };
