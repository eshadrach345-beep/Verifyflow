"use strict";
const { getUsdNgnRate, usdCentsToNgnKobo } = require("../../lib/fx");
const { visitorCountry } = require("../../lib/payment-options");
const { queueInvoiceEmail } = require("../../lib/customer-emails");
const { randomBytes } = require("node:crypto");
const { getPool, getSessionUser, sendJson, readJson, sameOrigin } = require("../../lib/auth");
const { createInvoice } = require("../../lib/nowpayments");
const { flutterwaveConfigured, flutterwaveOptionsFor, initiateFlutterwavePayment } = require("../../lib/flutterwave");
const { ensureFlutterwaveSchema } = require("../../lib/flutterwave-schema");
const { enforceAuthRateLimit, pruneExpiredRateLimits } = require("../../lib/rate-limit");
const { validateWalletFundingAmount, validateNairaFunding } = require("../../lib/wallet-funding-rules");
const { paidCheckoutGateReason } = require("../../lib/paid-checkout-gate");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }
  if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: "Request could not be verified." });

  // Preview deployments share production database credentials; never initiate real wallet payments there.
  if (process.env.VERCEL_ENV === "preview") {
    return sendJson(res, 503, { ok: false, error: "Wallet funding is available only on the live VerifyFlow website." });
  }
  if (process.env.VERCEL_ENV === "production" && process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED !== "true") {
    return sendJson(res, 503, { ok: false, error: "Wallet funding is temporarily paused until VerifyFlow finishes live payment and supplier verification." });
  }
  if (process.env.VERCEL_ENV === "production") {
    const fundingGateReason = paidCheckoutGateReason(process.env);
    if (fundingGateReason) return sendJson(res, 503, { ok: false, error: fundingGateReason });
  }

  let body;
  try { body = await readJson(req); }
  catch { return sendJson(res, 400, { ok: false, error: "Enter a valid wallet amount." }); }

  try {
    const user = await getSessionUser(req);
    if (!user) return sendJson(res, 401, { ok: false, error: "Please sign in to fund your wallet." });
    if (await enforceAuthRateLimit(req, res, {
      scope: "wallet-deposit", identifier: user.id, ipLimit: 30, identityLimit: 10, windowSeconds: 3600
    })) return;
    await pruneExpiredRateLimits();

    const paymentMethod = String(body.paymentMethod || "").trim().toLowerCase();
    if (!["nowpayments", "flutterwave"].includes(paymentMethod)) {
      return sendJson(res, 400, { ok: false, error: "Choose Flutterwave or Crypto to fund your wallet." });
    }
    if (paymentMethod === "flutterwave" && !flutterwaveConfigured()) {
      return sendJson(res, 503, {
        ok: false,
        code: "FLUTTERWAVE_NOT_CONFIGURED",
        error: "Flutterwave payments are not available yet. Please check the production Flutterwave secret key and webhook secret hash."
      });
    }

    const country = visitorCountry(req);
    const nigeria = !country || country === "NG";
    const nairaKobo = paymentMethod === "flutterwave" && nigeria && body.amountNgnKobo != null
      ? Number(body.amountNgnKobo)
      : null;
    let walletAmountMinor = Number(body.amountUsdCents);

    if (nairaKobo == null) {
      const fundingValidation = validateWalletFundingAmount(walletAmountMinor, paymentMethod);
      if (!fundingValidation.ok) {
        return sendJson(res, 400, {
          ok: false,
          error: fundingValidation.message,
          minimumAmountMinor: fundingValidation.minimumAmountMinor
        });
      }
    }

    const nairaCheckout = rate => {
      if (nairaKobo != null) {
        const validation = validateNairaFunding(nairaKobo, rate);
        if (!validation.ok) return { error: validation.message };
        return {
          currency: "NGN",
          amountMinor: nairaKobo,
          usdAmountMinor: validation.walletAmountMinor,
          usdNgnRate: rate
        };
      }
      const amountKobo = usdCentsToNgnKobo(walletAmountMinor, rate);
      if (amountKobo < 100000) return { error: "The minimum deposit is ₦1,000." };
      return {
        currency: "NGN",
        amountMinor: amountKobo,
        usdAmountMinor: walletAmountMinor,
        usdNgnRate: rate
      };
    };

    let checkout = { currency: "USD", amountMinor: walletAmountMinor };
    if (paymentMethod === "flutterwave" && nigeria) {
      let fx;
      try { fx = await getUsdNgnRate(); }
      catch (error) {
        console.error("[wallet/deposit/fx]", error.code || "FX_RATE_UNAVAILABLE");
        return sendJson(res, 503, {
          ok: false,
          error: "Naira payments are temporarily unavailable. Please try again shortly or use Crypto. No wallet balance has been added."
        });
      }
      checkout = nairaCheckout(fx.rate);
      if (checkout.error) return sendJson(res, 400, { ok: false, error: checkout.error });
      walletAmountMinor = checkout.usdAmountMinor;
    }

    const paymentReference = "VFWALLET_" + randomBytes(12).toString("hex").toUpperCase();
    // Use VerifyFlow's actual production domain; do not send customers to the retired .live URL.
    const configuredBase = String(process.env.PUBLIC_APP_URL || "").trim().replace(/\\/+$/, "");
    const base = /^https:\\/\\/verifyflow\\.us\\.ci$/i.test(configuredBase)
      ? configuredBase
      : "https://verifyflow.us.ci";
    const callbackUrl = base + "/payment-return.html?paymentReference=" + encodeURIComponent(paymentReference);
    const pool = getPool();

    if (paymentMethod === "flutterwave") await ensureFlutterwaveSchema(pool);
    await pool.query(
      "INSERT INTO vf_wallet_topups (user_id,payment_reference,payment_currency,payment_amount_minor,wallet_amount_minor,status,provider) VALUES ($1,$2,$3,$4,$5,'initiated',$6)",
      [user.id, paymentReference, checkout.currency, checkout.amountMinor, walletAmountMinor, paymentMethod]
    );

    try {
      let initialized;
      if (paymentMethod === "nowpayments") {
        initialized = await createInvoice({
          amountMinor: walletAmountMinor,
          orderId: paymentReference,
          description: "VerifyFlow wallet deposit",
          successUrl: callbackUrl
        });
      } else {
        initialized = await initiateFlutterwavePayment({
          // Flutterwave requires the payer's email for checkout and receipts; the optional profile name is not sent.
          email: user.email,
          amountMinor: checkout.amountMinor,
          currency: checkout.currency,
          reference: paymentReference,
          redirectUrl: callbackUrl,
          paymentOptions: flutterwaveOptionsFor(nigeria),
          meta: { type: "wallet_deposit", userId: String(user.id), walletAmountMinor }
        });
      }

      const checkoutUrl = initialized.invoiceUrl || initialized.checkoutUrl;
      await pool.query(
        "UPDATE vf_wallet_topups SET checkout_url=$2,status='pending',transaction_reference=$3,provider_response=$4::jsonb,updated_at=NOW() WHERE payment_reference=$1",
        [
          paymentReference,
          checkoutUrl,
          paymentMethod === "nowpayments" ? initialized.invoiceId : null,
          JSON.stringify({
            provider: paymentMethod,
            environment: paymentMethod === "flutterwave" ? "live" : null,
            usdNgnRate: checkout.usdNgnRate || null,
            ipCountry: country
          })
        ]
      );
      queueInvoiceEmail(user, {
        reference: paymentReference,
        walletAmountMinor,
        paymentAmountMinor: checkout.amountMinor,
        paymentCurrency: checkout.currency,
        method: paymentMethod,
        payUrl: checkoutUrl
      });
      return sendJson(res, 200, {
        ok: true,
        checkoutUrl,
        paymentReference,
        walletAmountMinor,
        paymentAmountMinor: checkout.amountMinor,
        currency: checkout.currency,
        provider: paymentMethod,
        note: "Wallet funds are credited only after the provider payment is verified."
      });
    } catch (error) {
      await pool.query(
        "UPDATE vf_wallet_topups SET status='failed',provider_status='INITIALIZATION_FAILED',updated_at=NOW() WHERE payment_reference=$1",
        [paymentReference]
      ).catch(() => {});
      console.error("[wallet/deposit/" + paymentMethod + "]", {
        code: error.code || "PAYMENT_INITIATION_FAILED",
        status: error.status || null,
        providerCode: error.providerCode || null,
        providerMessage: error.providerMessage || "No provider response details"
      });
      return sendJson(res, 502, {
        ok: false,
        error: "The selected payment provider could not start wallet funding. No wallet balance has been added."
      });
    }
  } catch (error) {
    console.error("[wallet/deposit]", error.code || error.message);
    const messages = {
      FLUTTERWAVE_CONFIG_MISSING: "Flutterwave payment credentials are not configured in Vercel.",
      FLUTTERWAVE_TEST_KEY_IN_PRODUCTION: "A Flutterwave test key cannot be used for live wallet funding."
    };
    return sendJson(res, 503, {
      ok: false,
      error: messages[error.code] || "Wallet funding is temporarily unavailable."
    });
  }
};
