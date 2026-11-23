"use strict";
const namesilo = require("../../lib/namesilo");

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(body));
}
function validDomain(value) {
  const domain = String(value || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/$/, "");
  if (domain.length > 253 || !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) return "";
  return domain;
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return json(res, 405, { ok: false, error: "Method not allowed." });
  }
  const domain = validDomain(req.query?.domain);
  if (!domain) return json(res, 400, { ok: false, error: "Enter a valid domain name, such as example.com." });
  if (!namesilo.configured()) return json(res, 503, { ok: false, configured: false, error: "Domain search is temporarily unavailable." });
  try {
    const reply = await namesilo.checkAvailability(domain);
    const availableRows = Array.isArray(reply?.available) ? reply.available : [];
    const unavailableRows = Array.isArray(reply?.unavailable) ? reply.unavailable : [];
    const invalidRows = Array.isArray(reply?.invalid) ? reply.invalid : [];
    const availableMatch = availableRows.find(item =>
      String(typeof item === "string" ? item : item?.domain || "").toLowerCase() === domain);
    const unavailableMatch = unavailableRows.some(item =>
      String(typeof item === "string" ? item : item?.domain || "").toLowerCase() === domain);
    const invalidMatch = invalidRows.some(item =>
      String(typeof item === "string" ? item : item?.domain || "").toLowerCase() === domain);
    return json(res, 200, {
      ok: true,
      domain,
      available: Boolean(availableMatch),
      status: invalidMatch ? "invalid" : availableMatch ? "available" : unavailableMatch ? "unavailable" : "unknown",
      supplierPriceUsd: availableMatch && typeof availableMatch === "object" && Number.isFinite(Number(availableMatch.price))
        ? Number(availableMatch.price) : null
    });
  } catch (error) {
    console.error("[domains/search]", error.code || "NAMESILO_ERROR");
    return json(res, 502, { ok: false, error: "NameSilo could not verify this domain right now." });
  }
};
