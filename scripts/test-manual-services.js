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
  assert.equal(services.length, 18, "Three shared hosting, three SSL, six Linux VPS and six Windows RDP plans including budget RDP should be published.");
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

  const linuxBudget = getManualService("linux_vps_budget");
  assert.equal(linuxBudget.retailPriceCents, 800);
  assert.equal(linuxBudget.supplierPriceCents, 400);
  assert.equal(linuxBudget.serverFamily, "linux");
  assert.deepEqual(linuxBudget.specifications.filter(item => /vCPU|RAM|SSD storage|transfer allowance/.test(item)), [
    "1 vCPU core", "1 GB RAM", "25 GB SSD storage", "1 TB monthly transfer allowance"
  ]);
  assert.match(linuxBudget.specifications.join(" "), /Manual VerifyFlow provisioning/);
  assert.ok(linuxBudget.osChoices.some(choice => choice.id === "ubuntu-24.04-lts"));
  assert.ok(linuxBudget.softwareChoices.some(choice => choice.id === "docker"));

  const linuxS = getManualService("linux_vps_s");
  const linuxM = getManualService("linux_vps_m");
  const linux45 = getManualService("linux_vps_45");
  const linuxL = getManualService("linux_vps_l");
  const linux75 = getManualService("linux_vps_75");
  const linuxPlans = [linuxBudget, linuxS, linuxM, linux45, linuxL, linux75];
  assert.deepEqual(linuxPlans.map(plan => plan.retailPriceCents), [800, 2000, 3500, 4500, 6000, 7500]);
  assert.deepEqual(linuxPlans.map(plan => plan.supplierPriceCents), [400, 1000, 1750, 2250, 3000, 3750]);
  assert.deepEqual(linuxPlans.map(plan => plan.specifications.find(item => /vCPU/.test(item))), [
    "1 vCPU core", "2 vCPU cores", "4 vCPU cores", "6 vCPU cores", "8 vCPU cores", "8 vCPU cores"
  ]);
  assert.deepEqual(linuxPlans.map(plan => plan.specifications.find(item => /RAM/.test(item))), [
    "1 GB RAM", "4 GB RAM", "8 GB RAM", "16 GB RAM", "16 GB RAM", "32 GB RAM"
  ]);
  assert.deepEqual(linuxPlans.map(plan => plan.specifications.find(item => /transfer allowance/.test(item))), [
    "1 TB monthly transfer allowance", "4 TB monthly transfer allowance", "8 TB monthly transfer allowance",
    "12 TB monthly transfer allowance", "16 TB monthly transfer allowance", "20 TB monthly transfer allowance"
  ]);
  assert.deepEqual(linuxPlans.map(plan => plan.specifications.find(item => item.includes("SSD storage"))), [
    "25 GB SSD storage", "80 GB SSD storage", "160 GB SSD storage", "240 GB NVMe SSD storage",
    "320 GB SSD storage", "480 GB NVMe SSD storage"
  ]);
  for (const plan of linuxPlans) {
    assert.equal(plan.retailPriceCents, plan.supplierPriceCents * 2, plan.id + " keeps 2x benchmark pricing.");
    assert.ok(plan.osChoices.some(choice => choice.id === "centos-stream-10"));
    assert.ok(plan.softwareChoices.some(choice => choice.id === "docker"));
    assert.match(plan.specifications.join(" "), /Manual VerifyFlow provisioning/);
  }
  const windowsBudget = getManualService("windows_rdp_budget");
  assert.equal(windowsBudget.retailPriceCents, 800);
  assert.equal(windowsBudget.supplierPriceCents, 400);
  assert.equal(windowsBudget.serverFamily, "windows");
  assert.ok(windowsBudget.osChoices.some(choice => choice.id === "windows-server-2025"));
  assert.match(windowsBudget.specifications.join(" "), /one valid RDP user licence/);
  const windowsPlans = [
    getManualService("windows_rdp_20"), getManualService("windows_rdp_s"),
    getManualService("windows_rdp_45"), getManualService("windows_rdp_m"),
    getManualService("windows_rdp_l")
  ];
  assert.deepEqual(windowsPlans.map(plan => plan.retailPriceCents), [2000, 3500, 4500, 6000, 7500]);
  assert.deepEqual(windowsPlans.map(plan => plan.supplierPriceCents), [1000, 1750, 2250, 3000, 3750]);
  assert.deepEqual(windowsPlans.map(plan => plan.specifications.find(item => /vCPU/.test(item))), [
    "1 vCPU core", "3 vCPU cores", "4 vCPU cores", "6 vCPU cores", "8 vCPU cores"
  ]);
  assert.deepEqual(windowsPlans.map(plan => plan.specifications.find(item => /RAM/.test(item))), [
    "2 GB RAM", "6 GB RAM", "8 GB RAM", "16 GB RAM", "32 GB RAM"
  ]);
  assert.deepEqual(windowsPlans.map(plan => plan.specifications.find(item => item.includes("SSD storage"))), [
    "45 GB SSD storage", "100 GB NVMe SSD storage", "160 GB NVMe SSD storage",
    "320 GB NVMe SSD storage", "480 GB NVMe SSD storage"
  ]);
  assert.deepEqual(windowsPlans.map(plan => plan.specifications.find(item => item.includes("transfer allowance"))), [
    "500 GB monthly transfer allowance", "2 TB monthly transfer allowance", "4 TB monthly transfer allowance",
    "5 TB monthly transfer allowance", "10 TB monthly transfer allowance"
  ]);
  for (const plan of windowsPlans) {
    assert.equal(plan.retailPriceCents, plan.supplierPriceCents * 2, plan.id + " keeps 2x benchmark pricing.");
    assert.match(plan.specifications.join(" "), /One remote desktop user only/);
    assert.match(plan.specifications.join(" "), /RDP user licensing must be confirmed for the selected location before payment/);
    assert.match(plan.specifications.join(" "), /Manual VerifyFlow provisioning/);
    assert.ok(plan.osChoices.some(choice => choice.id === "windows-server-2022"));
    assert.ok(plan.softwareChoices.some(choice => choice.id === "iis"));
  }

  const windowsS = windowsPlans[1];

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
  console.log("VerifyFlow manual hosting, SSL, five-tier Linux VPS, six-tier Windows RDP, benchmark pricing and server-option validation tests passed.");
} finally {
  for (const [key, value] of Object.entries(envBefore)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}
