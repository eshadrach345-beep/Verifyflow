// 5SIM answers RECEIVED as soon as a number is issued, before any SMS arrives.
// Such an order must stay open (refundable on TIMEOUT), never be marked delivered.
const assert = require("node:assert/strict");
const { mapSupplierState, customerOtpDelivery } = require("../lib/fulfilment");

const waiting = { id: 1167961005, sms: [], phone: "+601169572953", status: "RECEIVED" };
const waitingDelivery = customerOtpDelivery(waiting, waiting.status);
assert.equal(waitingDelivery.code, null);
assert.equal(waitingDelivery.received, false, "an issued number with no SMS is not a delivered code");
assert.equal(waitingDelivery.status, "waiting");
assert.equal(mapSupplierState("sms_otp", "RECEIVED", waitingDelivery), "submitted", "RECEIVED without a code keeps the order open");

const withCode = { ...waiting, sms: [{ text: "Your WhatsApp code: 123-456", code: "123456" }] };
const codeDelivery = customerOtpDelivery(withCode, withCode.status);
assert.equal(codeDelivery.code, "123456");
assert.equal(mapSupplierState("sms_otp", "RECEIVED", codeDelivery), "completed", "a code completes the order");
assert.equal(mapSupplierState("sms_otp", "FINISHED", codeDelivery), "completed");
assert.equal(mapSupplierState("sms_otp", "TIMEOUT", waitingDelivery), "failed", "no code by the deadline fails and refunds");
assert.equal(mapSupplierState("sms_otp", "CANCELED", waitingDelivery), "failed");
console.log("OTP waiting-state tests passed (RECEIVED with no SMS stays open, code completes, TIMEOUT refunds).");
