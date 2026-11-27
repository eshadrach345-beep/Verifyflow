"use strict";

const assert = require("node:assert/strict");
const {
  listManualServices, getManualService, validateServiceDetails, MARGIN_MULTIPLIER
} = require("../lib/manual-services");
const { fulfilmentEnabledForOrder } = require("../lib/fulfilment");

const envBefore = {
  VERCEL_ENV: process.env.VERCEL_ENV,
  VERIFYFLOW_LIVE_ORDERS_ENABLED: process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED,
  VERIFYFLOW_MANUAL_FULFILMENT_ENABLED: process.env.VERIFYFLOW_MANUAL_FULFILMENT_ENABLED,
  SQUAD_ENVIRONMENT: process.env.SQUAD_ENVIRONMENT
};

try {
  process.env.VERCEL_ENV = "production";
  process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED = "false";
  process.env.VERIFYFLOW_MANUAL_FULFILMENT_ENABLED = "true";
  assert.ok(listManualServices().every(item => item.orderingEnabled === false),
    "Manual products must stay locked while global live orders are disabled.");

  process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED = "true";
  const services = listManualServices();
  assert.equal(services.length, 6, "Three hosting and three SSL products should be published.");
  for (const service of services) {
    const full = getManualService(service.id);
    assert.equal(service.orderingEnabled, true);
    assert.ok(service.priceCents >= Math.ceil(full.supplierPriceCents * MARGIN_MULTIPLIER - 1e-9),
      service.id + " must include at least the configured 20% VerifyFlow margin.");
    assert.equal(service.productType, "manual_service");
    assert.equal(service.currency, "USD");
  }
  assert.equal(getManualService("hosting_starter").retailPriceCents, 1200);
  assert.equal(getManualService("hosting_premium").retailPriceCents, 1800);
  assert.equal(getManualService("hosting_turbo").retailPriceCents, 3000);
  assert.equal(getManualService("ssl_positive").retailPriceCents, 1151);
  assert.equal(getManualService("ssl_essential").retailPriceCents, 1800);
  assert.equal(getManualService("ssl_extended_validation").retailPriceCents, 11999);

  assert.equal(validateServiceDetails("example.com - WordPress hosting"), "example.com - WordPress hosting");
  assert.throws(() => validateServiceDetails(""), error => error.code === "MANUAL_SERVICE_DETAILS_INVALID");
  assert.throws(() => getManualService("unknown"), error => error.code === "MANUAL_SERVICE_NOT_FOUND");

  process.env.SQUAD_ENVIRONMENT = "LIVE";
  assert.equal(fulfilmentEnabledForOrder("manual", {}, process.env, "manual_service"), false,
    "Manual products must never be passed to automated supplier auto-buy.");
  console.log("VerifyFlow manual hosting and SSL product pricing and fulfilment-gate tests passed.");
} finally {
  for (const [key, value] of Object.entries(envBefore)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}
