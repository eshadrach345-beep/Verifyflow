"use strict";

const { getSessionUser, sendJson, readJson, sameOrigin } = require("../../lib/auth");
const businessEmail = require("../../lib/business-email");
const domainTools = require("../../lib/business-email-domain");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }
  if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: "Request could not be verified." });

  let body;
  try { body = await readJson(req); }
  catch { return sendJson(res, 400, { ok: false, error: "Submit a valid domain verification request." }); }

  try {
    const user = await getSessionUser(req);
    if (!user) return sendJson(res, 401, { ok: false, error: "Please sign in to verify your domain." });
    if (!await businessEmail.externalDomainsSchemaReady()) {
      return sendJson(res, 503, { ok: false, error: "Existing-domain Business Email setup is not ready yet. Please use a VerifyFlow-registered domain for now.", code: "BUSINESS_EMAIL_EXTERNAL_DOMAIN_SCHEMA_NOT_READY" });
    }
    const domain = domainTools.normalizeDomain(body.domain);
    const key = businessEmail.domainVerificationKey();
    const action = String(body.action || "").trim().toLowerCase();

    if (action === "issue") {
      const challenge = domainTools.createVerificationChallenge({ userId: user.id, domain, key });
      return sendJson(res, 200, { ok: true, challenge });
    }
    if (action === "verify") {
      await domainTools.verifyDomainDns({
        userId: user.id,
        domain,
        token: body.token,
        key
      });
      return sendJson(res, 200, { ok: true, verified: true, domain });
    }
    return sendJson(res, 400, { ok: false, error: "Choose the issue or verify action." });
  } catch (error) {
    if (error.status && error.status < 500) {
      return sendJson(res, error.status, { ok: false, error: error.message, code: error.code });
    }
    console.error("[business-email/domain-verification]", error.code || "BUSINESS_EMAIL_DOMAIN_VERIFICATION_FAILED");
    return sendJson(res, 503, {
      ok: false,
      error: "Domain verification is temporarily unavailable. Please try again."
    });
  }
};
