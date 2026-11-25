"use strict";
const assert = require("node:assert/strict");
const api = require("../lib/resellerspanel");

async function main() {
  assert.deepEqual({ ...api.phpUnserialize('a:2:{s:2:"ok";b:1;s:5:"plans";a:2:{i:0;s:3:"one";i:1;s:3:"two";}}') }, {
    ok: true, plans: ["one", "two"]
  });
  assert.equal(api.phpUnserialize('i:42;'), 42);
  assert.equal(api.phpUnserialize('N;'), null);
  assert.throws(() => api.phpUnserialize('O:8:"stdClass":0:{}'));
  assert.throws(() => api.phpUnserialize('a:1:{i:0;s:99:"short";}'));

  const original = {
    host: process.env.RESELLERSPANEL_API_HOST,
    username: process.env.RESELLERSPANEL_AUTH_USERNAME,
    password: process.env.RESELLERSPANEL_AUTH_PASSWORD,
    fetch: global.fetch
  };
  try {
    process.env.RESELLERSPANEL_API_HOST = "https://api.duoservers.com";
    process.env.RESELLERSPANEL_AUTH_USERNAME = "store-test";
    process.env.RESELLERSPANEL_AUTH_PASSWORD = "not-a-real-secret";
    let captured;
    global.fetch = async (url, options) => {
      captured = { url, options, body: String(options.body) };
      return { ok: true, status: 200, text: async () => 'a:2:{s:10:"error_code";i:0;s:5:"plans";a:0:{}}' };
    };
    const response = await api.call("products", "get_plans", { currencies: ["USD"] });
    assert.equal(response.error_code, 0);
    assert.deepEqual(response.plans, []);
    assert.equal(captured.url, "https://api.duoservers.com/");
    assert.equal(captured.options.method, "POST");
    assert.match(captured.body, /auth_username=store-test/);
    assert.match(captured.body, /section=products/);
    assert.match(captured.body, /command=get_plans/);
    assert.match(captured.body, /currencies%5B0%5D=USD/);
    assert.match(captured.body, /return_type=serialization/);
    assert.doesNotMatch(captured.body, /TEST_MODE/);

    global.fetch = async () => ({
      ok: true, status: 200,
      text: async () => 'a:2:{s:10:"error_code";i:12;s:9:"error_msg";s:12:"Not allowed!";}'
    });
    await assert.rejects(api.call("products", "get_plans"), error => error.code === "RESELLERSPANEL_API_12");

    global.fetch = async (url, options) => {
      captured = { url, options, body: String(options.body) };
      return { ok: true, status: 200, text: async () => 'a:1:{s:5:"ready";b:1;}' };
    };
    await api.call("order", "create", { payment_method: "Wallet" }, { testMode: true });
    assert.equal(captured.url, "https://api.duoservers.com/?TEST_MODE=1");
    assert.doesNotMatch(String(captured.body), /TEST_MODE/);
  } finally {
    for (const [key, value] of Object.entries({
      RESELLERSPANEL_API_HOST: original.host,
      RESELLERSPANEL_AUTH_USERNAME: original.username,
      RESELLERSPANEL_AUTH_PASSWORD: original.password
    })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    global.fetch = original.fetch;
  }
  console.log("ResellersPanel API client tests passed.");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
