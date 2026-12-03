"use strict";
// The live deployment's install step does not run db/migrate, so the provider constraints that allow
// 'flutterwave' are updated on first use, in Production only (preview deployments share the live
// database and must never change its schema). Mirrors db/migrations/039_flutterwave_payment_provider.sql.
const fs = require("node:fs");
const path = require("node:path");

const MIGRATION_VERSION = "039_flutterwave_payment_provider";
const SQL = fs.readFileSync(path.join(__dirname, "..", "db", "migrations", MIGRATION_VERSION + ".sql"), "utf8");

let ready = null;

function ensureFlutterwaveSchema(db, env = process.env) {
  if (env.VERCEL_ENV !== "production") return Promise.resolve(false);
  if (!ready) {
    ready = (async () => {
      const found = await db.query(
        "SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname IN ('vf_wallet_topups_provider_check','vf_payment_webhook_events_provider_check')"
      );
      const defs = (found.rows || []).map(row => String(row.def || ""));
      if (defs.length === 2 && defs.every(def => def.includes("flutterwave"))) return true;
      // One multi-statement query runs as a single implicit transaction in PostgreSQL, so the constraints
      // are swapped together or not at all (a pooled connection cannot hold BEGIN/COMMIT across queries).
      await db.query(SQL);
      await db.query("INSERT INTO vf_schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING", [MIGRATION_VERSION]).catch(() => {});
      console.info("[flutterwave-schema] payment provider constraints now allow flutterwave");
      return true;
    })().catch(error => {
      ready = null;
      console.error("[flutterwave-schema]", error.code || error.message);
      return false;
    });
  }
  return ready;
}

module.exports = { ensureFlutterwaveSchema, MIGRATION_VERSION, SQL };
