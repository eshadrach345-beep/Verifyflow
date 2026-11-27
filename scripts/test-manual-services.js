"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const {
  listManualServices, getManualService, validateServiceDetails, validateManualServerOptions,
  MARGIN_MULTIPLIER, SERVER_MARGIN_MULTIPLIER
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
  assert.equal(services.length, 13, "Three shared hosting, three SSL, three Linux VPS, four Windows RDP plans including budget RDP should be published.");
  for (const service of services) {
    const full = getManualService(service.id);
    assert.equal(service.orderingEnabled, true);
    const multiplier = full.serverFamily ? SERVER_MARGIN_MULTIPLIER : MARGIN_MULTIPLIER;
    assert.ok(service.priceCents >= Math.ceil(full.supplierPriceCents * multiplier - 1e-9),
      service.id + " must include its configured VerifyFlow markup.");
    assert.equal(service.productType, "manual_service");
    assert.equal(service.currency, "USD");
  }
  assert.equal(getManualService("hosting_starter").retailPriceCents, 1200);
  assert.equal(getManualService("hosting_premium").retailPriceCents, 1800);
  assert.equal(getManualService("hosting_turbo").retailPriceCents, 3000);
  assert.equal(getManualService("ssl_positive").retailPriceCents, 1151);
  assert.equal(getManualService("ssl_essential").retailPriceCents, 1800);
  assert.equal(getManualService("ssl_extended_validation").retailPriceCents, 11999);

  const linuxS = getManualService("linux_vps_s");
  const linuxM = getManualService("linux_vps_m");
  const linuxL = getManualService("linux_vps_l");
  assert.equal(linuxS.retailPriceCents, 4800);
  assert.equal(linuxM.retailPriceCents, 9600);
  assert.equal(linuxL.retailPriceCents, 19200);
  assert.match(linuxS.specifications.join(" "), /4 TB monthly transfer/);
  assert.match(linuxM.specifications.join(" "), /5 TB monthly transfer/);
  assert.match(linuxL.specifications.join(" "), /6 TB monthly transfer/);
  for (const plan of [linuxS, linuxM, linuxL]) {
    assert.equal(plan.retailPriceCents, plan.supplierPriceCents * 2,
      plan.id + " must retail at exactly 2x its comparison benchmark.");
    assert.ok(plan.osChoices.some(choice => choice.id === "centos-stream-10"),
      "Linux plans must offer CentOS Stream, not unsupported end-of-life CentOS Linux.");
    assert.ok(plan.softwareChoices.some(choice => choice.id === "docker"));
  }

  const windowsBudget = getManualService("windows_rdp_budget");
  assert.equal(windowsBudget.retailPriceCents, 800);
  assert.equal(windowsBudget.supplierPriceCents, 400);
  assert.equal(windowsBudget.retailPriceCents, windowsBudget.supplierPriceCents * 2);
  assert.equal(windowsBudget.serverFamily, "windows");
  assert.ok(windowsBudget.osChoices.some(choice => choice.id === "windows-server-2025"));
  assert.match(windowsBudget.specifications.join(" "), /one valid RDP user licence/);
  const windowsS = getManualService("windows_rdp_s");
  const windowsM = getManualService("windows_rdp_m");
  const windowsL = getManualService("windows_rdp_l");
  assert.equal(windowsS.retailPriceCents, 9198);
  assert.equal(windowsM.retailPriceCents, 14398);
  assert.equal(windowsL.retailPriceCents, 26398);
  for (const plan of [windowsS, windowsM, windowsL]) {
    assert.equal(plan.retailPriceCents, plan.supplierPriceCents * 2,
      plan.id + " must retail at exactly 2x its comparison benchmark.");
    assert.ok(plan.osChoices.some(choice => choice.id === "windows-server-2022"));
    assert.match(plan.specifications.join(" "), /RDP user licen[cs]es? must be confirmed/);
    assert.ok(plan.softwareChoices.some(choice => choice.id === "iis"));
  }

  const selection = validateManualServerOptions(linuxS, {
    osId: "centos-stream-10",
    softwareIds: ["docker", "nginx", "docker"],
    preferredRegion: "Europe",
    notes: "Deploy a small Node.js API"
  });
  assert.equal(selection.selection.operatingSystem, "CentOS Stream 10");
  assert.deepEqual(selection.selection.software.map(item => item.id), ["docker", "nginx"],
    "Server application selections must be unique and validated against the plan.");
  assert.match(selection.summary, /CentOS Stream 10/);
  assert.match(selection.summary, /Docker & Docker Compose, Nginx/);
  assert.throws(() => validateManualServerOptions(linuxS, { osId: "centos-linux-7" }),
    error => error.code === "MANUAL_SERVER_OS_INVALID");
  assert.throws(() => validateManualServerOptions(windowsS, { osId: "ubuntu-24.04-lts" }),
    error => error.code === "MANUAL_SERVER_OS_INVALID");
  assert.throws(() => validateManualServerOptions(linuxS, { osId: "ubuntu-24.04-lts", softwareIds: ["unknown-app"] }),
    error => error.code === "MANUAL_SERVER_SOFTWARE_INVALID");
  assert.throws(() => validateManualServerOptions(linuxS, { osId: "ubuntu-24.04-lts", softwareIds: Array(9).fill("docker") }),
    error => error.code === "MANUAL_SERVER_SOFTWARE_INVALID");

  assert.equal(validateServiceDetails("example.com - WordPress hosting"), "example.com - WordPress hosting");
  assert.throws(() => validateServiceDetails(""), error => error.code === "MANUAL_SERVICE_DETAILS_INVALID");
  assert.throws(() => getManualService("unknown"), error => error.code === "MANUAL_SERVICE_NOT_FOUND");

  process.env.SQUAD_ENVIRONMENT = "LIVE";
  assert.equal(fulfilmentEnabledForOrder("manual", {}, process.env, "manual_service"), false,
    "VerifyFlow manual products must never be passed to automated supplier auto-buy.");
  const fulfilmentSource = fs.readFileSync(require("node:path").join(__dirname, "../lib/fulfilment.js"), "utf8");
  assert.ok(fulfilmentSource.includes('order.provider === "manual" || metadata.checkout.supplierPriceCents == null') &&
    fulfilmentSource.includes('? null : Number(metadata.checkout.supplierPriceCents)'),
    "Manual server benchmark prices must not be recorded as actual costs before the admin enters the real fulfilment cost.");
  console.log("VerifyFlow manual hosting, SSL, Linux VPS, Windows RDP, 2x pricing and server-option validation tests passed.");
} finally {
  for (const [key, value] of Object.entries(envBefore)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}
