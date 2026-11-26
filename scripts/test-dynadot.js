"use strict";

const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");

async function main() {
  process.env.DYNADOT_API_KEY = "test-api-key";
  process.env.DYNADOT_API_SECRET = "test-api-secret";
  process.env.DYNADOT_API_BASE_URL = "https://api.dynadot.com/unexpected-prefix";
  process.env.DYNADOT_MODE = "production";
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async (url, options = {}) => {
    calls.push({ url: new URL(String(url)), options });
    return new Response(JSON.stringify({ code: 200, message: "success", data: { available: true } }), {
      status: 200, headers: { "Content-Type": "application/json" }
    });
  };
  try {
    const dynadot = require("../lib/dynadot");
    const { validateRegistrationContact } = require("../lib/domain-contact");
    const webhook = require("../api-handlers/webhooks/dynadot");
    const raw = Buffer.from(JSON.stringify({ event: "domain_registration", event_id: 123, timestamp: 1700000000000, data: { domain: "example.com" } }));
    const hookKey = "test-hook-key", hookSecret = "test-hook-secret", hookPath = "/api/webhooks/dynadot", hookRequestId = "request-123";
    const hookMessage = [hookKey, hookPath, hookRequestId, raw.toString("utf8")].join("\n");
    const hookSignature = createHmac("sha256", hookSecret).update(hookMessage).digest("base64");
    assert.equal(webhook.verifySignature({ key: hookKey, secret: hookSecret, pathAndQuery: hookPath, requestId: hookRequestId, rawBody: raw, signature: hookSignature }), true);
    assert.equal(webhook.verifySignature({ key: hookKey, secret: hookSecret, pathAndQuery: hookPath, requestId: hookRequestId, rawBody: raw, signature: "invalid" }), false);
    assert.equal(dynadot.configured(), true);
    const validRegistrant = validateRegistrationContact({
      firstName: "Ada", lastName: "Lovelace", address: "10 Example Street",
      city: "London", state: "London", postalCode: "SW1A 1AA", country: "GB",
      email: "ada@example.com", phone: "+44.02079460000"
    });
    assert.ok(validRegistrant, "valid domain registrant contact must pass supplier-neutral validation");
    assert.equal(validRegistrant.email, "ada@example.com");
    assert.equal(validRegistrant.phone, "+44.02079460000");
    assert.equal(validateRegistrationContact({
      firstName: "Ada", lastName: "Lovelace", address: "10 Example Street",
      city: "London", state: "London", postalCode: "SW1A 1AA", country: "GB",
      email: "not-an-email", phone: "+44.02079460000"
    }), null, "invalid registrant email must be rejected");
    assert.equal(validateRegistrationContact({
      firstName: "Ada", lastName: "Lovelace", address: "10 Example Street",
      city: "London", state: "London", postalCode: "SW1A 1AA", country: "GB",
      email: "ada@example.com", phone: "02079460000"
    }), null, "phone must include a country calling code");

    const catalog = require("../api-handlers/domains/catalog");
    const snakeTld = catalog.normalizeTld({
      tld: "com", currency: "USD", price_unit: "year",
      all_years_register_price: ["12.00"], all_years_renew_price: ["14.00"], transfer_price: "12.00"
    });
    assert.equal(snakeTld.tld, ".com");
    assert.equal(snakeTld.registrationUsd, 12);
    assert.equal(snakeTld.renewalUsd, 14);
    assert.equal(snakeTld.transferUsd, 12);
    const camelTld = catalog.normalizeTld({
      tld: "net", currencyType: "USD", priceUnit: "year",
      allYearsRegisterPrice: [{ price: "10.00" }],
      allYearsRenewPrice: [{ price: "11.00" }], transferPrice: "10.00"
    });
    assert.equal(camelTld.registrationUsd, 10);
    assert.equal(camelTld.renewalUsd, 11);
    const countryCodeTld = catalog.normalizeTld({
      tld: "co.uk", currency: "USD",
      all_years_register_price: ["15.00"],
      all_years_renew_price: ["17.00"],
      transfer_price: "15.00"
    });
    assert.equal(countryCodeTld.tld, ".co.uk");
    assert.equal(countryCodeTld.transferUsd, 15);
    assert.equal(catalog.normalizeTld({ tld: "co..uk", all_years_register_price: ["10"] }), null);
    await dynadot.searchDomain("example.com", { showPrice: true, currency: "usd" });
    await dynadot.getTldPrices({ currency: "usd", page: 0, pageSize: 100, showMultiYear: true });
    const call = calls[0];
    assert.equal(call.url.pathname, "/restful/v2/domains/example.com/search");
    assert.equal(call.url.searchParams.get("show_price"), "true");
    assert.equal(call.options.headers.Authorization, "Bearer test-api-key");
    assert.equal(call.options.headers["Content-Type"], "application/json");
    const expected = createHmac("sha256", "test-api-secret")
      .update(["test-api-key", call.url.pathname + call.url.search, call.options.headers["X-Request-ID"], ""].join("\n"))
      .digest("base64");
    assert.equal(call.options.headers["X-Signature"], expected);
    assert.equal(calls[1].url.pathname, "/restful/v2/domains/get_tld_price");
    assert.equal(calls[1].url.searchParams.get("page_size"), "100");
    assert.equal(calls[1].url.searchParams.get("show_multi_year_price"), "true");
    await dynadot.registerDomain("example.com", { domain: { duration: 1 } });
    assert.equal(calls[2].url.pathname, "/restful/v2/domains/example.com/register");
    assert.equal(calls[2].options.method, "POST");
    await dynadot.transferDomain("example.com", { domain: { auth_code: "sample" } });
    assert.equal(calls[3].url.pathname, "/restful/v2/domains/example.com/transfer_in");
    await dynadot.renewDomain("example.com", { duration: 1, year: 2027 });
    assert.equal(calls[4].url.pathname, "/restful/v2/domains/example.com/renew");
    await dynadot.getOrder("123456");
    assert.equal(calls[5].url.pathname, "/restful/v2/orders/123456");
    await dynadot.getTransferStatus("example.com", "transfer_in");
    assert.equal(calls[6].url.pathname, "/restful/v2/domains/example.com/transfer_status");
    assert.equal(calls[6].url.searchParams.get("transfer_type"), "transfer_in");
    await dynadot.getTldPrices({ currency: "usd", page: 0, pageSize: 100, showMultiYear: true, tlds: ["co", "co.uk"] });
    assert.equal(calls[7].url.searchParams.get("tlds"), "co,co.uk");
    assert.throws(() => dynadot.getOrder("../bad"), error => error.code === "DYNADOT_INVALID_ORDER_ID");
    assert.throws(() => dynadot.searchDomain("not a domain"), error => error.code === "DYNADOT_INVALID_DOMAIN");
    process.env.DYNADOT_MODE = "sandbox";
    process.env.DYNADOT_SANDBOX_API_KEY = "sandbox-api-key";
    process.env.DYNADOT_SANDBOX_API_SECRET = "sandbox-api-secret";
    process.env.DYNADOT_SANDBOX_API_BASE_URL = "https://api-sandbox.dynadot.com/unexpected-prefix";
    await dynadot.searchDomain("sandbox.example.com");
    assert.equal(calls[8].url.origin, "https://api-sandbox.dynadot.com");
    assert.equal(calls[8].url.pathname, "/restful/v2/domains/sandbox.example.com/search");
    assert.equal(calls[8].options.headers.Authorization, "Bearer sandbox-api-key");
    process.env.DYNADOT_MODE = "production";
    await dynadot.getDomainRecords("example.com");
    assert.equal(calls[9].url.pathname, "/restful/v2/domains/example.com/records");
    assert.equal(calls[9].options.method, "GET");
    const dnsPayload = {
      dns_main_list: [{ record_type: "mx", record_value1: "mail.example.test", record_value2: "10" }],
      dns_sub_list: [{ sub_host: "autodiscover", record_type: "cname", record_value1: "mail.example.test" }],
      ttl: 3600,
      add_dns_to_current_setting: true
    };
    await dynadot.addDomainRecords("example.com", dnsPayload);
    assert.equal(calls[10].url.pathname, "/restful/v2/domains/example.com/records");
    assert.equal(calls[10].options.method, "POST");
    assert.deepEqual(JSON.parse(calls[10].options.body), dnsPayload);
    assert.equal(calls[10].options.headers.Authorization, "Bearer test-api-key");
    assert.ok(calls[10].options.headers["X-Signature"]);
    assert.throws(() => dynadot.addDomainRecords("example.com", { dns_main_list: [], dns_sub_list: [] }),
      error => error.code === "DYNADOT_DNS_RECORDS_INVALID");
    await dynadot.getAccountInfo();
    assert.equal(calls[11].url.pathname, "/restful/v2/accounts/info");

    global.fetch = async () => new Response(JSON.stringify({ message: "Unauthorized", code: 401 }), {
      status: 401, headers: { "Content-Type": "application/json" }
    });
    await assert.rejects(
      dynadot.getAccountInfo(),
      error => error.status === 401 &&
        error.code === "DYNADOT_HTTP_401" &&
        error.rawBody === JSON.stringify({ message: "Unauthorized", code: 401 })
    );
    console.log("Dynadot API client tests passed (HMAC signatures, auth, raw provider error capture, search, TLD pricing, register, transfer, renewal and DNS read/append request construction).");
  } finally {
    global.fetch = originalFetch;
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
