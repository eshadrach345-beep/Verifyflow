const assert = require("node:assert/strict");
const { REQUIRED_MIGRATIONS, REQUIRED_TABLES, buildLaunchChecks } = require("../lib/launch-readiness");

function makeEnv(overrides = {}) {
  return {
    VERIFYFLOW_ADMIN_EMAILS: "owner@example.com",
    SQUAD_SECRET_KEY: "squad-secret-present",
    SQUAD_API_BASE_URL: "https://sandbox-api-d.squadco.com",
    SQUAD_WEBHOOK_URL: "https://verifyflow.us.ci/api/payments/squad-webhook",
    VERIFYFLOW_LIVE_ORDERS_ENABLED: "true",
    GRIZZLYSMS_API_KEY: "grizzly-key-present",
    GRIZZLYSMS_FULFILMENT_ENABLED: "true",
    GRIZZLYSMS_AUTOBUY_CONFIRMED: "true",
    FIVESIM_API_KEY: "fivesim-key-present",
    FIVESIM_FULFILMENT_ENABLED: "true",
    FIVESIM_AUTOBUY_CONFIRMED: "true",
    VERIFYFLOW_SQUAD_WEBHOOK_CONFIRMED: "true",
    VERIFYFLOW_LEGAL_BUSINESS_NAME: "Example Trading Ltd",
    VERIFYFLOW_BUSINESS_ADDRESS: "Business address supplied by owner",
    VERIFYFLOW_SUPPORT_EMAIL: "support@example.com",
    VERIFYFLOW_POLICIES_REVIEWED: "true",
    VERIFYFLOW_TAX_SETUP_CONFIRMED: "true",
    VERIFYFLOW_REFUND_PROCESS_CONFIRMED: "true",
    ...overrides
  };
}

function readyDatabase() {
  return {
    connected: true,
    tables: REQUIRED_TABLES.slice(),
    migrations: REQUIRED_MIGRATIONS.slice()
  };
}

function get(checks, id) {
  return checks.find(item => item.id === id);
}

const complete = buildLaunchChecks(makeEnv(), readyDatabase());
assert.equal(complete.some(item => item.required && item.status === "needs_action"), true);
assert.equal(get(complete, "database").status, "ready");
assert.equal(get(complete, "squad_credentials").status, "review");
assert.equal(get(complete, "squad_webhook").status, "review");
assert.equal(get(complete, "schema").status, "ready");
assert.ok(REQUIRED_MIGRATIONS.includes("010_smm_categories"), "Launch readiness must require the SMM category migration");
assert.ok(REQUIRED_MIGRATIONS.includes("011_squad_payment_provider"), "Launch readiness must require the Squad payment migration");
assert.ok(REQUIRED_MIGRATIONS.includes("018_cloudzy_renewal_lifecycle"), "Launch readiness must require Cloudzy renewal lifecycle migration");
assert.equal(get(complete, "cloudzy_renewal_cron").status, "needs_action");
const cronReady = buildLaunchChecks(makeEnv({ CRON_SECRET: "cron-secret-present" }), readyDatabase());
assert.equal(get(cronReady, "cloudzy_renewal_cron").status, "review");
assert.equal(get(complete, "email_security").status, "needs_action");
assert.equal(get(complete, "grizzlysms_key").status, "review");
assert.equal(get(complete, "fivesim_key").status, "review");
assert.equal(get(complete, "justanotherpanel").required, false);
assert.equal(get(complete, "grizzlysms_autobuy").status, "review");
assert.equal(get(complete, "fivesim_autobuy").status, "review");
assert.equal(get(complete, "justanotherpanel_autobuy").status, "optional");

const incomplete = buildLaunchChecks({}, { connected: false, tables: [], migrations: [] });
assert.equal(get(incomplete, "database").status, "needs_action");
assert.equal(get(incomplete, "schema").status, "needs_action");
assert.equal(get(incomplete, "squad_credentials").status, "needs_action");
assert.equal(get(incomplete, "squad_credentials").status, "needs_action");
assert.equal(get(incomplete, "grizzlysms_autobuy").status, "needs_action");
assert.equal(get(incomplete, "fivesim_autobuy").status, "needs_action");
assert.equal(get(incomplete, "justanotherpanel_autobuy").status, "optional");

const safeDefaults = buildLaunchChecks(makeEnv({
  VERIFYFLOW_LIVE_ORDERS_ENABLED: "false",
  GRIZZLYSMS_FULFILMENT_ENABLED: "false",
  GRIZZLYSMS_AUTOBUY_CONFIRMED: "false",
  FIVESIM_FULFILMENT_ENABLED: "false",
  FIVESIM_AUTOBUY_CONFIRMED: "false"
}), readyDatabase());
assert.equal(get(safeDefaults, "grizzlysms_autobuy").status, "needs_action");
assert.equal(get(safeDefaults, "fivesim_autobuy").status, "needs_action");
assert.equal(get(safeDefaults, "live_orders").status, "needs_action");

const smmApproved = buildLaunchChecks(makeEnv({
  JUSTANOTHERPANEL_FULFILMENT_ENABLED: "true",
  JUSTANOTHERPANEL_AUTOBUY_CONFIRMED: "true"
}), readyDatabase());
assert.equal(get(smmApproved, "justanotherpanel_autobuy").status, "review");

const noSecretsReturned = JSON.stringify(complete);
assert.equal(noSecretsReturned.includes("key-present"), false);
assert.equal(noSecretsReturned.includes("squad-secret-present"), false);
assert.equal(noSecretsReturned.includes("secret-present"), false);
assert.equal(noSecretsReturned.includes("grizzly-key-present"), false);
assert.equal(noSecretsReturned.includes("fivesim-key-present"), false);

console.log("Launch readiness checks passed (database, migrations, launch gates and secret redaction).");
