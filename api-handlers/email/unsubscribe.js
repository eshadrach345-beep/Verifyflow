"use strict";
// One-click unsubscribe from VerifyFlow tips (onboarding emails). Account and order emails still arrive.
const { getPool } = require("../../lib/auth");
const { unsubscribe, validUnsubscribe } = require("../../lib/onboarding-emails");

const page = (title, text) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title} – VerifyFlow</title>
<style>body{margin:0;font-family:system-ui,-apple-system,Segoe UI,sans-serif;background:#eef1ea;color:#0f1111;display:grid;place-items:center;min-height:100vh}main{background:#fff;border-radius:16px;padding:32px 28px;max-width:440px;margin:20px;box-shadow:0 10px 30px rgba(0,0,0,.08)}h1{font-size:22px;margin:0 0 10px}p{color:#3c4447;line-height:1.6}a{color:#0f1111;font-weight:700}</style></head>
<body><main><h1>${title}</h1><p>${text}</p><p><a href="/">Back to VerifyFlow</a></p></main></body></html>`;

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  const url = new URL(req.url, "https://www.verifyflow.live");
  const userId = url.searchParams.get("u") || "";
  const token = url.searchParams.get("t") || "";
  if (!validUnsubscribe(userId, token)) { res.statusCode = 400; return res.end(page("Link not valid", "This unsubscribe link is incomplete or has expired. Use the link from the most recent email.")); }
  try {
    await unsubscribe(getPool(), userId);
    res.statusCode = 200;
    return res.end(page("You're unsubscribed", "You won't get VerifyFlow tips and reminders any more. Emails about your account, payments and orders will still arrive."));
  } catch (error) {
    console.error("[email/unsubscribe]", error.code || error.message);
    res.statusCode = 503;
    return res.end(page("Please try again", "We couldn't save that right now. Please open the link again in a minute."));
  }
};
