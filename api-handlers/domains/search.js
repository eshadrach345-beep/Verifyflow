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
    return /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain) ? [domain] : [];
  }
  if (typeof value !== "object") return [];
  const text = value.$t || value["#text"] || value.name || value.value;
  if (typeof text === "string") return bucketDomains(text);
  if (value.domain !== undefined) return bucketDomains(value.domain);
  return Object.values(value).flatMap(bucketDomains);
}
function validDomain(value) {
  const domain = String(value || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0];
  if (domain.length > 253 || !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) return "";
  return domain;
}
function validName(value) {
  const name = String(value || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0];
  if (!name || name.length > 63 || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(name)) return "";
  return name;
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return json(res, 405, { ok: false, error: "Method not allowed." });
  }
  if (!namesilo.configured()) return json(res, 503, { ok: false, configured: false, error: "Domain search is temporarily unavailable." });
  try {
    const rawDomain = String(req.query?.domain || "").trim();
    const exactDomain = validDomain(rawDomain);
    const bareName = validName(req.query?.name || (!rawDomain.includes(".") ? rawDomain : ""));
    if (!exactDomain && !bareName) return json(res, 400, { ok: false, error: "Enter a domain name, such as example, example.com or choose an extension." });

    const prices = await namesilo.getPrices();
    const popular = [".com", ".net", ".org", ".xyz", ".co", ".io", ".ai", ".app", ".site", ".online", ".store", ".dev"];
    const requested = String(req.query?.extensions || "").split(",").map(value => value.trim().toLowerCase()).filter(Boolean);
    const requestedTlds = requested.length ? requested : popular;
    const tldPrices = new Map(prices.map(item => [String(item.tld || "").toLowerCase().startsWith(".") ? String(item.tld).toLowerCase() : "." + String(item.tld || "").toLowerCase(), item]));
    let candidates;
    if (exactDomain) {
      const matchedPrice = prices.filter(item => exactDomain.endsWith(String(item.tld || "").toLowerCase()))
        .sort((a, b) => String(b.tld || "").length - String(a.tld || "").length)[0] || null;
      const tld = matchedPrice?.tld || "." + exactDomain.split(".").pop();
      candidates = [{ domain: exactDomain, tld, price: matchedPrice || tldPrices.get(tld) }];
    } else {
      candidates = requestedTlds.slice(0, 12).map(value => {
        const tld = value.startsWith(".") ? value : "." + value;
        return { domain: bareName + tld, tld, price: tldPrices.get(tld) };
      });
    }
    candidates = candidates.filter(item => item.price && Number(item.price.registrationUsd) > 0 && ![".us", ".ca", ".eu"].includes(item.tld));
    if (!candidates.length) return json(res, 200, { ok: true, name: bareName || exactDomain.split(".")[0], results: [], message: "No supported registration prices were found for those extensions." });

    // NameSilo accepts comma-separated domains; one batch keeps suggestion searches to a single registrar request.
    const reply = await namesilo.checkAvailability(candidates.map(item => item.domain).join(","));
    const available = new Set(bucketDomains(reply?.available));
    const unavailable = new Set(bucketDomains(reply?.unavailable));
    const invalid = new Set(bucketDomains(reply?.invalid));
    const results = candidates.map(item => {
      const status = invalid.has(item.domain) ? "invalid" : available.has(item.domain) ? "available" : unavailable.has(item.domain) ? "unavailable" : "unknown";
      return { domain: item.domain, available: status === "available" ? true : status === "unavailable" ? false : null,
        registrationSupported: true, status, supplierPriceUsd: Number(item.price.registrationUsd) };
    });
    if (exactDomain && results[0]) return json(res, 200, { ok: true, ...results[0], results });
    return json(res, 200, { ok: true, name: bareName, results });
  } catch (error) {
    console.error("[domains/search]", error.code || "NAMESILO_ERROR");
    return json(res, 502, { ok: false, error: "NameSilo could not verify these domains right now." });
  }
};
