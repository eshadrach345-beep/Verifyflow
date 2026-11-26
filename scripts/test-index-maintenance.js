"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const sql = fs.readFileSync("db/migrations/031_prelaunch_index_maintenance.sql", "utf8");
for (const index of [
  "vf_wallet_topups_payment_reference_repair_uidx",
  "vf_wallet_topups_user_history_repair_idx",
  "vf_wallet_transactions_history_repair_idx",
  "vf_wallet_transactions_reference_repair_uidx"
]) assert.ok(sql.includes("DROP INDEX IF EXISTS public." + index), "Expected safe duplicate-index cleanup for " + index);
assert.ok(sql.includes("CREATE INDEX IF NOT EXISTS vf_support_messages_sender_user_id_idx"));
assert.ok(sql.includes("ON public.vf_support_messages (sender_user_id)"));
assert.ok(!sql.includes("DROP INDEX IF EXISTS public.vf_wallet_topups_payment_reference_key"), "Preserve the constraint-backed unique index");
assert.ok(!sql.includes("DROP INDEX IF EXISTS public.vf_wallet_transactions_reference_idx"), "Preserve the canonical wallet ledger uniqueness index");
console.log("Pre-launch database index maintenance migration checks passed.");
