"use strict";
const namesilo = require("../../lib/namesilo");

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(body));
}
function bucketDomains(value) {
  if (value == null) return [];
  if (Array.isArray(value)) return value.flatMap(bucketDomains);
  if (typeof value === "string") {
    const domain = value.trim().toLowerCase();
    return /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z]{2,63}$/.test(domain) ? [domain] : [];
  }
  if (typeof value !== "object") return [];
  // NameSilo's JSON wrapper can return either arrays or singleton XML-style
  // objects: {domain:"example.com"}, {domain:[...]}, or {$t:"example.com"}.
  const text = value.$t || value["#text"] || value.name || value.value;
  if (typeof text === "string") return bucketDomains(text);
  if (value.domain !== undefined) return bucketDomains(value.domain);
  return Object.values(value).flatMap(bucketDomains);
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
    const availableRows = bucketDomains(reply?.available);
    const unavailableRows = bucketDomains(reply?.unavailable);
    const invalidRows = bucketDomains(reply?.invalid);
    const availableMatch = availableRows.includes(domain);
    const unavailableMatch = unavailableRows.includes(domain);
    const invalidMatch = invalidRows.includes(domain);
    const status = invalidMatch ? "invalid" : availableMatch ? "available" : unavailableMatch ? "unavailable" : "unknown";
    return json(res, 200, {
      ok: true,
      domain,
      available: status === "available" ? true : status === "unavailable" ? false : null,
      status,
      supplierPriceUsd: null
    });
  } catch (error) {
    console.error("[domains/search]", error.code || "NAMESILO_ERROR");
    return json(res, 502, { ok: false, error: "NameSilo could not verify this domain right now." });
  }
};
