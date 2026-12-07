"use strict";
// Same approach as lib/zenithpay-schema.js: the provider constraint that allows 'banktransfer' is updated on first
// use, in Production only (preview deployments share the live database). Mirrors
// db/migrations/041_bank_transfer_payment_provider.sql; scripts/test-bank-transfer.js checks they match.
const MIGRATION_VERSION = "041_bank_transfer_payment_provider";
const SQL = "-- Direct bank transfer into VerifyFlow's own account becomes a wallet top-up provider ('banktransfer').\n-- Applied on first use in Production by lib/bank-transfer-schema.js (the deploy step does not run migrations).\nALTER TABLE public.vf_wallet_topups DROP CONSTRAINT IF EXISTS vf_wallet_topups_provider_check;\nALTER TABLE public.vf_wallet_topups\n  ADD CONSTRAINT vf_wallet_topups_provider_check\n  CHECK (provider IN ('monnify', 'squad', 'nowpayments', 'flutterwave', 'zenithpay', 'banktransfer'));\n";

let ready = null;

function ensureBankTransferSchema(db, env = process.env) {
  if (env.VERCEL_ENV !== "production") return Promise.resolve(false);
  if (!ready) {
    ready = (async () => {
      const found = await db.query("SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname='vf_wallet_topups_provider_check'");
      const defs = (found.rows || []).map(row => String(row.def || ""));
      if (defs.length === 1 && defs[0].includes("banktransfer")) return true;
      await db.query(SQL);
      await db.query("INSERT INTO vf_schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING", [MIGRATION_VERSION]).catch(() => {});
      console.info("[bank-transfer-schema] wallet top-ups now allow banktransfer");
      return true;
    })().catch(error => {
      ready = null;
      console.error("[bank-transfer-schema]", error.code || error.message);
      return false;
    });
  }
  return ready;
}

module.exports = { ensureBankTransferSchema, MIGRATION_VERSION, SQL };
