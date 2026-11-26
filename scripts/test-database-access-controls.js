"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const migration = fs.readFileSync(
  path.join(__dirname, "../db/migrations/034_revoke_public_internal_data_grants.sql"),
  "utf8"
);
const readiness = fs.readFileSync(
  path.join(__dirname, "../lib/launch-readiness.js"),
  "utf8"
);

assert.match(migration, /c\.relname LIKE 'vf\\_%' ESCAPE/);
assert.match(migration, /REVOKE ALL PRIVILEGES ON TABLE/);
assert.match(migration, /FROM PUBLIC, anon, authenticated/);
assert.match(migration, /REVOKE ALL PRIVILEGES ON SEQUENCE/);
assert.match(migration, /ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public/);
assert.match(migration, /REVOKE ALL ON TABLES FROM anon, authenticated/);
assert.match(migration, /REVOKE ALL ON SEQUENCES FROM anon, authenticated/);
assert.ok(!/\b(DROP TABLE|TRUNCATE|DELETE FROM)\b/i.test(migration), "the access-control migration must not delete application data");
assert.ok(readiness.includes('"034_revoke_public_internal_data_grants"'), "launch readiness must require the access-control migration");

console.log("VerifyFlow internal table access-control migration tests passed.");
