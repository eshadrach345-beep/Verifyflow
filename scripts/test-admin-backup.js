"use strict";
const assert = require("assert");
const { buildBackup, SECRET } = require("../api-handlers/admin/backup");
const fake = { query: async (sql) => {
  if (/information_schema/.test(sql)) return { rows: [{ table_name: "vf_users" }, { table_name: "vf_orders" }] };
  if (/vf_users/.test(sql)) return { rows: [{ id: 1, email: "a@b.c", password_hash: "x", session_token: "y" }] };
  return { rows: [{ id: 9 }] };
} };
(async () => {
  const b = await buildBackup(fake);
  assert.deepStrictEqual(Object.keys(b.tables).sort(), ["vf_orders", "vf_users"]);
  assert.deepStrictEqual(b.tables.vf_users[0], { id: 1, email: "a@b.c" }, "passwords and tokens are left out");
  assert.ok(SECRET.test("key_hash"));
  assert.ok(require("fs").readFileSync(require("path").join(__dirname, "..", "admin.html"), "utf8").includes('href="/api/admin/backup"'));
  console.log("Admin backup tests passed.");
})().catch((e) => { console.error(e); process.exit(1); });
