"use strict";

const assert = require("node:assert/strict");
const commerce = require("../api-handlers/domains/dynadot-commerce");

assert.equal(commerce.validDomain("example.com"), "example.com");
assert.equal(commerce.validDomain("https://Example.COM/"), "example.com");
assert.equal(commerce.validDomain("not a domain"), "");

assert.equal(commerce.priceForYears(["10.00", "18.00", "25.00"], 1), 10);
assert.equal(commerce.priceForYears(["10.00", "18.00", "25.00"], 2), 18);
assert.equal(commerce.priceForYears("10.00", 2), null);
assert.equal(commerce.priceForYears(["10.00"], 2), null);

assert.equal(commerce.apiOrderId({ data: { order_id: 12345 } }), "12345");
assert.equal(commerce.apiOrderId({ data: { orderId: "98765" } }), "98765");
assert.equal(commerce.apiOrderId({ order_id: "55" }), "55");
assert.equal(commerce.apiOrderId({ data: { order_id: "../bad" } }), "");

const contact = commerce.buildRegistrantContact({
  firstName: "Ada",
  lastName: "Okafor",
  address: "12 Marina Road",
  city: "Lagos",
  state: "Lagos",
  postalCode: "100001",
  country: "NG",
  email: "ada@example.com",
  phone: "+234.8012345678"
});
assert.deepEqual(contact, {
  name: "Ada Okafor",
  email: "ada@example.com",
  phone_number: "8012345678",
  phone_cc: "234",
  address1: "12 Marina Road",
  city: "Lagos",
  state: "Lagos",
  zip: "100001",
  country: "NG"
});
assert.throws(() => commerce.buildRegistrantContact({}), error => error.code === "DYNADOT_CONTACT_INVALID");

const expiry = commerce.expiryDate(1767225600);
assert.equal(expiry.toISOString(), "2026-01-01T00:00:00.000Z");
assert.equal(commerce.expiryDate("not-a-date"), null);
const info = commerce.domainInfo({
  data: { domain_name: "example.com", expiration_date: 1767225600, status: "active" }
}, "example.com");
assert.equal(info.status, "active");
assert.equal(info.expiration.toISOString(), "2026-01-01T00:00:00.000Z");
assert.equal(commerce.domainInfo({
  data: { domain_name: "other.com", expiration_date: 1767225600, status: "active" }
}, "example.com"), null);
assert.equal(commerce.domainInfo({
  data: { domain_name: "example.com", expiration_date: 1767225600, status: "expired" }
}, "example.com"), null);

assert.equal(commerce.isDefiniteRejection({ status: 400 }), true);
assert.equal(commerce.isDefiniteRejection({ status: 409 }), false, "409 may indicate an existing supplier order and must be reconciled");
assert.equal(commerce.isDefiniteRejection({ providerCode: 400, status: 200 }), true);
assert.equal(commerce.isDefiniteRejection({ status: 503 }), false);
assert.equal(commerce.isDefiniteRejection({ status: 200 }), false);

console.log("Dynadot commerce validation and safety tests passed.");
