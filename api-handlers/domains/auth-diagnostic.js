"use strict";

const { timingSafeEqual } = require("node:crypto");
const dynadot = require("../../lib/dynadot");

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, private");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(body));
}

function tokenMatches(supplied, expected) {
  const left = Buffer.from(String(supplied || ""), "utf8");
  const right = Buffer.from(String(expected || ""), "utf8");
  return left.length > 0 && left.length === right.length && timingSafeEqual(left, right);
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return json(res, 405, { ok: false, error: "Method not allowed." });
  }

  const expectedToken = String(process.env.DYNADOT_AUTH_DIAGNOSTIC_TOKEN || "");
  const suppliedToken = String(req.query?.token || "");
  if (!tokenMatches(suppliedToken, expectedToken)) {
    return json(res, 404, { ok: false, error: "Not found." });
  }

  if (!dynadot.configured()) {
    return json(res, 200, { ok: false, configured: false, reason: "credentials_missing" });
  }

  try {
    const result = await dynadot.getAccountInfo();
    return json(res, 200, {
      ok: true,
      configured: true,
      providerStatus: 200,
      accountDataReturned: Boolean(result && result.data && typeof result.data === "object")
    });
  } catch (error) {
    return json(res, 200, {
      ok: false,
      configured: true,
      providerStatus: Number.isInteger(error.status) ? error.status : null,
      providerCode: Number.isFinite(Number(error.providerCode)) ? Number(error.providerCode) : null,
      clientErrorCode: String(error.code || "DYNADOT_ERROR")
    });
  }
};
