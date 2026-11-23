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
    const availableGroup = reply?.available;
    const unavailableGroup = reply?.unavailable;
    const namesFrom = value => {
      if (Array.isArray(value)) return value.map(item => String(item?.domain || item?.name || item || "").toLowerCase());
      if (value && typeof value === "object") return Object.values(value).map(item => String(item?.domain || item?.name || item || "").toLowerCase());
      if (typeof value === "string") return value.toLowerCase().split(/[\\s,]+/).filter(Boolean);
      return [];
    };
    const isAvailable = namesFrom(availableGroup).includes(domain);
    const isUnavailable = namesFrom(unavailableGroup).includes(domain);
    return json(res, 200, {
      ok: true, domain,
      available: isAvailable ? true : isUnavailable ? false : null,
      result: reply
    });
  } catch (error) {
    console.error("[domains/search]", error.code || "NAMESILO_ERROR");
    return json(res, 502, { ok: false, error: "NameSilo could not verify this domain right now." });
  }
};
