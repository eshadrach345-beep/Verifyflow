"use strict";

// HeroSMS WhatsApp numbers: parsing, price cap, refusals, and that an order completes
// only when a code arrives (and is refunded when HeroSMS cancels with no code).
const assert = require("node:assert/strict");

process.env.HEROSMS_API_KEY = "herosms-test-key";
process.env.DATABASE_URL = process.env.DATABASE_URL || "postgres://verifyflow-test:secret@example.invalid/verifyflow";
const herosms = require("../lib/herosms");
const { mapSupplierState, customerOtpDelivery, fulfilmentEnabledForOrder } = require("../lib/fulfilment");
const { sealCatalogProductToken, openCatalogProductToken } = require("../lib/catalog-token");

const calls = [];
let answers = {};
global.fetch = async url => {
  const u = new URL(String(url));
  const action = u.searchParams.get("action");
  calls.push({ action, params: Object.fromEntries(u.searchParams) });
  const answer = typeof answers[action] === "function" ? answers[action](u.searchParams) : answers[action];
  if (answer === undefined) throw new Error("unexpected action " + action);
  return { ok: true, status: 200, text: async () => typeof answer === "string" ? answer : JSON.stringify(answer) };
};

function orderState(serviceData) {
  const delivery = customerOtpDelivery(serviceData, serviceData.status);
  return mapSupplierState("sms_otp", serviceData.status, delivery);
}

(async () => {
  assert.equal(herosms.isoFromName("Nigeria"), "ng");
  assert.equal(herosms.isoFromName("United Kingdom"), "gb");
  assert.equal(herosms.isoFromName("Indonesia"), "id");
  assert.equal(herosms.isoFromName("USA"), "us");

  answers = {
    getCountries: { 19: { id: 19, eng: "Nigeria", visible: 1 }, 6: { id: 6, eng: "Indonesia", visible: 1 }, 99: { id: 99, eng: "Hidden", visible: 0 } },
    getPrices: { 19: { wa: { cost: 0.55, count: 120 }, tg: { cost: 0.3, count: 5 } } }
  };
  assert.equal(await herosms.countryIdForIso("ng"), 19);
  const offers = await herosms.getOtpOffers(19);
  assert.deepEqual(offers, [{ product: "wa", name: "WhatsApp", supplierPriceCents: 55, availableCount: 120 }], "only WhatsApp is sold by default");
  const quote = await herosms.quoteOtpProduct("wa", "ng", 19);
  assert.equal(quote.provider, "herosms");
  assert.equal(quote.salePriceCents, 155, "same OTP pricing as 5SIM: under $1 cost adds $1");
  assert.deepEqual(quote.supplierInput, { service: "wa", countryId: 19, countryCode: "ng", maxPriceCents: 55 });

  // Purchase sends the paid price as maxPrice and starts in the waiting state.
  calls.length = 0;
  answers.getNumberV2 = { activationId: "555001", phoneNumber: "2348012345678", activationCost: "0.55" };
  const bought = await herosms.createOtpActivation("wa", 19, 55);
  assert.equal(calls[0].params.maxPrice, "0.55");
  assert.equal(bought.supplierOrderId, "555001");
  assert.equal(bought.chargedPriceCents, 55);
  assert.equal(bought.supplierData.phoneNumber, "+2348012345678");
  assert.equal(orderState(bought.supplierData), "submitted", "a fresh number is waiting, not delivered");

  // Refusals mean nothing was bought, so the order is refunded at once.
  answers.getNumberV2 = "NO_NUMBERS";
  await assert.rejects(herosms.createOtpActivation("wa", 19, 55), e => e.code === "HEROSMS_NO_NUMBERS" && e.noPurchase === true);
  answers.getNumberV2 = "WRONG_MAX_PRICE:0.80";
  await assert.rejects(herosms.createOtpActivation("wa", 19, 55), e => e.code === "HEROSMS_PRICE_CHANGED" && e.noPurchase === true);
  answers.getNumberV2 = "NO_BALANCE";
  await assert.rejects(herosms.createOtpActivation("wa", 19, 55), e => e.code === "SUPPLIER_INSUFFICIENT_BALANCE");

  // A dearer number than approved is cancelled straight away.
  calls.length = 0;
  answers.getNumberV2 = { activationId: "555002", phoneNumber: "2348099999999", activationCost: "0.90" };
  answers.setStatus = "ACCESS_CANCEL";
  await assert.rejects(herosms.createOtpActivation("wa", 19, 55), e => e.code === "HEROSMS_PRICE_CHANGED" && e.noPurchase === true);
  assert.ok(calls.some(c => c.action === "setStatus" && c.params.status === "8" && c.params.id === "555002"));

  // Status mapping.
  answers.getStatus = "STATUS_WAIT_CODE";
  const waiting = { ...bought.supplierData, ...(await herosms.getOtpActivation("555001")) };
  assert.equal(orderState(waiting), "submitted");
  answers.getStatus = "STATUS_OK:482913";
  const got = { ...waiting, ...(await herosms.getOtpActivation("555001")) };
  assert.equal(got.code, "482913");
  assert.equal(orderState(got), "completed", "a code completes the order");
  assert.equal(customerOtpDelivery(got, got.status).phoneNumber, "+2348012345678");
  answers.getStatus = "STATUS_CANCEL";
  const cancelled = { ...waiting, ...(await herosms.getOtpActivation("555001")) };
  assert.equal(orderState(cancelled), "failed", "no code and cancelled by HeroSMS means refund");
  const afterCode = { ...got, ...(await herosms.getOtpActivation("555001")) };
  assert.equal(orderState(afterCode), "completed", "a delivered code is never turned into a refund later");
  answers.getStatus = "STATUS_WAIT_RETRY:111222";
  assert.equal((await herosms.getOtpActivation("555001")).status, "code_received");

  answers.setStatus = "EARLY_CANCEL_DENIED";
  await assert.rejects(herosms.cancelOtpActivation("555001"), e => e.code === "HEROSMS_EARLY_CANCEL_DENIED");

  answers.getBalance = "ACCESS_BALANCE:3.21";
  assert.equal(await herosms.getBalanceCents(), 321);

  assert.equal(herosms.isUncertainError({ code: "HEROSMS_TIMEOUT" }), true);
  assert.equal(herosms.isUncertainError({ code: "HEROSMS_NO_NUMBERS", status: 409 }), false);

  // Switches: nothing is bought until both HeroSMS flags are true.
  const approved = { SQUAD_ENVIRONMENT: "LIVE", VERIFYFLOW_LIVE_ORDERS_ENABLED: "true", HEROSMS_API_KEY: "k", HEROSMS_FULFILMENT_ENABLED: "true", HEROSMS_AUTOBUY_CONFIRMED: "true" };
  assert.equal(fulfilmentEnabledForOrder("herosms", {}, approved, "sms_otp"), true);
  assert.equal(fulfilmentEnabledForOrder("herosms", {}, { ...approved, HEROSMS_FULFILMENT_ENABLED: "false" }, "sms_otp"), false);
  assert.equal(fulfilmentEnabledForOrder("herosms", {}, { ...approved, HEROSMS_AUTOBUY_CONFIRMED: "false" }, "sms_otp"), false);
  assert.equal(fulfilmentEnabledForOrder("herosms", {}, approved, "long_term_number"), false);

  const token = sealCatalogProductToken({ provider: "herosms", productType: "sms_otp", productId: "wa", country: "ng", countryId: 19, productName: "WhatsApp" });
  assert.deepEqual(openCatalogProductToken(token), { provider: "herosms", productType: "sms_otp", productId: "wa", country: "ng", countryId: 19, productName: "WhatsApp" });

  console.log("HeroSMS WhatsApp OTP tests passed.");
})().catch(error => { console.error(error); process.exit(1); });
