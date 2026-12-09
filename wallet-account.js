"use strict";
(() => {
  const panel = document.getElementById("panel-wallet");
  if (!panel) return;

  const balance = document.getElementById("wallet-balance");
  const message = document.getElementById("wallet-message");
  const transactions = document.getElementById("wallet-transactions");
  const count = document.getElementById("wallet-transaction-count");
  const form = document.getElementById("wallet-fund-form");
  const amount = document.getElementById("wallet-fund-amount");
  const paymentMethod = document.getElementById("wallet-fund-method");
  // Both payment methods are shown as visible choices; read the selected one.
  const selectedProvider = () =>
    paymentMethod?.querySelector('input[name="wallet-fund-method"]:checked')?.value || "banktransfer";
  const country = document.getElementById("wallet-fund-country");
  const countryField = document.getElementById("wallet-fund-country-field");
  if (country) {
    const countryCodes = "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" ");
    const labels = new Intl.DisplayNames(["en"], { type: "region" });
    country.replaceChildren(new Option("Select your country", ""));
    countryCodes.map(code => ({ code, name: labels.of(code) || code }))
      .sort((a, b) => a.name.localeCompare(b.name))
      .forEach(item => country.add(new Option(item.name, item.code)));
  }
  const submit = document.getElementById("wallet-fund-submit");
  const fundMessage = document.getElementById("wallet-fund-message");

  // Nigeria pays in Naira through Squad: show the Naira amount before checkout.
  const ngnQuote = document.getElementById("wallet-fund-ngn");
  let usdNgnRate = null, rateRequest = null, outsideNigeria = false;
  const squadButton = () => outsideNigeria ? "Pay by card ↗" : "Fund wallet with Squad ↗";
  const methodName = provider => provider === "nowpayments" ? "Crypto" : provider === "flutterwave" ? "Flutterwave" : provider === "zenithpay" || provider === "banktransfer" ? "Bank transfer" : squadName();
  const methodButton = provider => provider === "nowpayments" ? "Fund wallet with Crypto ↗" : provider === "flutterwave" ? "Fund wallet with Flutterwave ↗" : provider === "zenithpay" ? "Pay by bank transfer ↗" : provider === "banktransfer" ? "Get bank details →" : squadButton();
  const squadName = () => outsideNigeria ? "card" : "Squad";
  const naira = kobo => new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(kobo / 100);
  // Nigerians paying in Naira (Squad, Flutterwave) type the amount in Naira, worth at least $1; the wallet
  // gets its dollar value at today's rate. Crypto and card payers abroad keep typing dollars.
  // Minimum $1 for every method: in Naira that is today's rate for $1, rounded up to ₦10.
  const ngnMin = () => usdNgnRate > 0 ? Math.ceil(usdNgnRate / 10) * 10 : 1500;
  const amountLabel = document.querySelector('label[for="wallet-fund-amount"]');
  let ngnMode = true; // the page starts on bank transfer, typed in Naira
  const isNgnProvider = provider => provider === "squad" || provider === "flutterwave" || provider === "zenithpay" || provider === "banktransfer";
  const maxNaira = () => Math.floor(1000 * usdNgnRate / 100) * 100;
  // Bank transfer and Flutterwave always charge Naira, so their amount is always typed in Naira (₦),
  // whatever country the visitor appears to be in. Only crypto is typed in dollars. The amount is
  // converted only when the customer switches between the two, never when the rate finishes loading.
  function applyAmountMode() {
    if (!amount) return;
    const want = isNgnProvider(selectedProvider());
    if (want && !ngnMode) {
      // A dollar amount (crypto, or a dollar link from an email) waits for today's rate before it becomes Naira.
      if (!(usdNgnRate > 0)) return;
      const usd = Number(amount.value) || 0;
      amount.value = String(Math.min(maxNaira(), Math.max(ngnMin(), Math.ceil(usd * usdNgnRate / 100) * 100)));
    } else if (!want && ngnMode) {
      amount.value = usdNgnRate > 0
        ? String(Math.min(1000, Math.max(1, Math.round((Number(amount.value) || 0) / usdNgnRate))))
        : "5";
    }
    ngnMode = want;
    amount.step = want ? "10" : "1";
    amount.min = want ? String(ngnMin()) : "1";
    amount.max = want ? (usdNgnRate > 0 ? String(maxNaira()) : "") : "1000";
    if (amountLabel) amountLabel.textContent = want ? "Amount to pay (₦)" : "Amount to add (USD)";
  }
  function renderNgnQuote() {
    if (!ngnQuote) return;
    const show = isNgnProvider(selectedProvider());
    const cents = Math.round(Number(amount?.value || 0) * 100);
    if (!show) { ngnQuote.hidden = true; return; }
    applyAmountMode();
    if (!usdNgnRate) {
      ngnQuote.hidden = false;
      ngnQuote.textContent = "Getting today's Naira rate…";
      if (!rateRequest) rateRequest = loadPaymentOptions()
        .catch(() => {}).finally(() => { rateRequest = null; if (usdNgnRate) renderNgnQuote(); else ngnQuote.textContent = "You will see the Naira amount on the payment page."; });
      return;
    }
    ngnQuote.hidden = false;
    if (ngnMode) {
      const kobo = Math.round(Number(amount?.value || 0)) * 100;
      if (!(kobo >= ngnMin() * 100)) { ngnQuote.textContent = "Minimum " + naira(ngnMin() * 100) + " ($1) · Rate: " + naira(usdNgnRate * 100) + " per $1."; return; }
      ngnQuote.innerHTML = "You pay <strong>" + esc(naira(kobo)) + "</strong> · your wallet gets <strong>" + esc(money(Math.floor(kobo / usdNgnRate))) + "</strong><small>Rate: " + esc(naira(usdNgnRate * 100)) + " per $1</small>";
      return;
    }
    if (!Number.isSafeInteger(cents) || cents <= 0) { ngnQuote.textContent = "Rate: " + naira(usdNgnRate * 100) + " per $1."; return; }
    const kobo = Math.ceil(cents * usdNgnRate / 100) * 100;
    ngnQuote.innerHTML = "You pay <strong>" + esc(naira(kobo)) + "</strong> · your wallet gets <strong>" + esc(money(cents)) + "</strong><small>Rate: " + esc(naira(usdNgnRate * 100)) + " per $1</small>";
  }
  // Visitors outside Nigeria (detected from their IP address) see card and crypto only.
  function loadPaymentOptions() {
    return fetch("/api/payment-options", { headers: { Accept: "application/json" }, cache: "no-store" })
      .then(response => response.json())
      .then(data => {
        if (!data || !data.ok) return;
        if (Number(data.usdNgnRate) > 0) usdNgnRate = Number(data.usdNgnRate);
        outsideNigeria = data.nigeria === false;
        const flutterwaveOption = paymentMethod?.querySelector('input[value="flutterwave"]')?.closest(".wallet-method-option");
        const zenithpayOption = paymentMethod?.querySelector('input[value="zenithpay"]')?.closest(".wallet-method-option");
        const bankOption = paymentMethod?.querySelector('input[value="banktransfer"]')?.closest(".wallet-method-option");
        if (bankOption) bankOption.hidden = !data.bankTransferEnabled;
        // Nigerian visitors start on direct bank transfer when it is available.
        const bankRadio = paymentMethod?.querySelector('input[value="banktransfer"]');
        if (data.bankTransferEnabled && bankRadio && !outsideNigeria && !new URLSearchParams(location.search).get("method")) bankRadio.checked = true;
        if (zenithpayOption) {
          zenithpayOption.hidden = !data.zenithpayEnabled;
          const detail = zenithpayOption.querySelector(".wallet-method-copy small");
          if (detail && outsideNigeria) detail.textContent = "Nigerian bank account needed · ZenithPay";
        }
        if (flutterwaveOption) {
          flutterwaveOption.hidden = !data.flutterwaveEnabled;
          const detail = flutterwaveOption.querySelector(".wallet-method-copy small");
          if (detail && outsideNigeria) detail.textContent = "Visa, Mastercard and Verve";
        }
        if (data.squadPaused) {
          // Squad / card is switched off for now: show crypto only.
          const squadOption = paymentMethod?.querySelector('input[value="squad"]')?.closest(".wallet-method-option");
          const cryptoRadio = paymentMethod?.querySelector('input[value="nowpayments"]');
          const flutterwaveRadio = paymentMethod?.querySelector('input[value="flutterwave"]');
          const zenithpayRadio = paymentMethod?.querySelector('input[value="zenithpay"]');
          if (squadOption) squadOption.hidden = true;
          if (selectedProvider() === "squad" || !paymentMethod?.querySelector('input[name="wallet-fund-method"]:checked')) {
            if (data.bankTransferEnabled && bankRadio) bankRadio.checked = true;
            else if (data.zenithpayEnabled && zenithpayRadio) zenithpayRadio.checked = true;
            else if (data.flutterwaveEnabled && flutterwaveRadio) flutterwaveRadio.checked = true;
            else if (cryptoRadio) cryptoRadio.checked = true;
          }
          if (data.flutterwaveEnabled || data.zenithpayEnabled || data.bankTransferEnabled) { updateFundingRequirements(); renderNgnQuote(); return; }
          if (paymentMethod && !paymentMethod.querySelector(".wallet-method-paused")) {
            const note = document.createElement("small");
            note.className = "wallet-method-paused";
            note.textContent = "Card and bank payments are coming soon. Pay with crypto (BTC, USDT and more) for now.";
            paymentMethod.append(note);
          }
          updateFundingRequirements();
          return;
        }
        const option = paymentMethod?.querySelector('input[value="squad"]')?.closest(".wallet-method-option");
        if (option && outsideNigeria) {
          const title = option.querySelector(".wallet-method-copy strong");
          const detail = option.querySelector(".wallet-method-copy small");
          if (title) title.textContent = "Card";
          if (detail) detail.textContent = "Visa, Mastercard and Verve";
          option.dataset.cardOnly = "true";
        }
        if (country && !country.value && /^[A-Z]{2}$/.test(String(data.country || ""))) country.value = data.country;
        updateFundingRequirements();
      })
      .catch(() => {});
  }
  // Links in invoice and reminder emails reopen the same top-up: ?amount=10.00&method=squad
  try {
    const params = new URLSearchParams(window.location.search);
    const requested = Number(params.get("amount"));
    // Email links carry the dollar amount: it is converted to Naira once today's rate has loaded.
    if (amount && Number.isFinite(requested) && requested >= 1 && requested <= 1000) {
      amount.value = String(requested);
      ngnMode = false;
      if (amountLabel) amountLabel.textContent = "Amount to add (USD)";
    }
    const method = params.get("method");
    const radio = (method === "nowpayments" || method === "flutterwave" || method === "banktransfer") &&
      paymentMethod?.querySelector('input[name="wallet-fund-method"][value="' + method + '"]');
    if (radio) radio.checked = true;
  } catch {}
  loadPaymentOptions().finally(renderNgnQuote);
  amount?.addEventListener("input", renderNgnQuote);
  country?.addEventListener("change", renderNgnQuote);
  paymentMethod?.addEventListener("change", renderNgnQuote);

  const money = minor => new Intl.NumberFormat("en-US", {
    style: "currency", currency: "USD"
  }).format(Number(minor || 0) / 100);
  const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));
  const dateLabel = value => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "Date unavailable" :
      date.toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  };

  async function load() {
    if (!panel || panel.hidden) return;
    message.textContent = "Refreshing your wallet balance…";
    try {
      const response = await fetch("/api/wallet", {
        credentials: "same-origin", cache: "no-store",
        headers: { Accept: "application/json" }
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 401) {
        window.location.assign("/account");
        return;
      }
      if (!response.ok || !data.ok) throw new Error(data.error || "Your wallet could not be loaded.");
      balance.textContent = money(data.wallet?.balanceMinor);
      message.textContent = "Available to spend on VerifyFlow products.";
      const rows = Array.isArray(data.wallet?.transactions) ? data.wallet.transactions : [];
      count.textContent = rows.length + " transaction" + (rows.length === 1 ? "" : "s");
      if (!rows.length) {
        transactions.innerHTML = '<div class="activity-empty">No wallet activity yet. Fund your wallet to get started.</div>';
      } else {
        transactions.innerHTML = rows.map(row => {
          const credit = Number(row.amountMinor) > 0;
          const amountLabel = (credit ? "+" : "−") + money(Math.abs(Number(row.amountMinor)));
          return '<article class="wallet-transaction"><div class="wallet-transaction-copy"><strong>' +
            esc(row.description || "Wallet transaction") + '</strong><small>' +
            esc(dateLabel(row.createdAt)) + ' · ' + esc(String(row.type || "transaction").replaceAll("_", " ")) +
            '</small></div><strong class="wallet-transaction-amount ' + (credit ? "credit" : "debit") + '">' +
            esc(amountLabel) + '</strong></article>';
        }).join("");
      }
    } catch (error) {
      message.textContent = error.message || "Your wallet is temporarily unavailable.";
    }
  }

  function updateFundingRequirements() {
    const provider = selectedProvider();
    applyAmountMode();
    const minimum = ngnMode ? ngnMin() : 1;
    if (amount) amount.min = String(minimum);
    const hint = amount?.closest(".profile-field")?.querySelector("small");
    if (hint) hint.textContent = ngnMode
      ? "Minimum " + naira(ngnMin() * 100) + " ($1) · Maximum " + naira(maxNaira() * 100) + " ($1,000) per deposit"
      : "Minimum $" + minimum + " with " + methodName(provider) + " · Maximum $1,000 per deposit";
    if (countryField) countryField.hidden = provider !== "squad";
    if (country) country.required = provider === "squad";
    if (submit && !submit.disabled) submit.textContent = methodButton(provider);
  }

  form?.addEventListener("submit", async event => {
    event.preventDefault();
    fundMessage.textContent = "";
    updateFundingRequirements();
    if (!form.reportValidity()) return;
    const usd = Number(amount.value);
    const provider = selectedProvider();
    const minimum = 1;
    if (ngnMode) {
      if (!Number.isFinite(usd) || usd < ngnMin() || usd > maxNaira()) {
        fundMessage.textContent = "Enter an amount between " + naira(ngnMin() * 100) + " and " + naira(maxNaira() * 100) + ".";
        return;
      }
    } else if (!Number.isFinite(usd) || usd < minimum || usd > 1000) {
      fundMessage.textContent = "Enter an amount between $" + minimum + " and $1,000 for " + methodName(provider) + ".";
      return;
    }
    // Large amounts are confirmed, so a mistyped figure is caught before the payment page opens.
    const shownAmount = ngnMode ? naira(Math.round(usd) * 100) : money(Math.round(usd * 100));
    if ((ngnMode ? usd >= 100000 : usd >= 100) && !window.confirm("You are about to pay " + shownAmount + ". Continue?")) return;
    submit.disabled = true;
    const countryCode = country?.value || "";
    if (provider === "squad" && !/^[A-Z]{2}$/.test(countryCode)) {
      fundMessage.textContent = "Select the country you are paying from before continuing.";
      submit.disabled = false;
      submit.textContent = squadButton();
      country?.focus();
      return;
    }
    submit.textContent = provider === "nowpayments" ? "Preparing crypto checkout…" : provider === "flutterwave" ? "Preparing Flutterwave checkout…" : provider === "zenithpay" ? "Preparing your transfer account…" : provider === "banktransfer" ? "Preparing bank details…" : outsideNigeria ? "Preparing card checkout…" : "Preparing Squad checkout…";
    try {
      const response = await fetch("/api/wallet/deposit", {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(ngnMode
          ? { amountNgnKobo: Math.round(usd) * 100, paymentMethod: provider, countryCode }
          : { amountUsdCents: Math.round(usd * 100), paymentMethod: provider, countryCode })
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 401) {
        window.location.assign("/account");
        return;
      }
      if (!response.ok || !data.ok || typeof data.checkoutUrl !== "string") {
        throw new Error(data.error || "Wallet funding could not be started.");
      }
      fundMessage.textContent = (provider === "nowpayments" ? "Crypto invoice is ready." : methodName(provider) + " checkout is ready.") + " Your balance will update after the payment is verified.";
      window.location.assign(data.checkoutUrl);
    } catch (error) {
      fundMessage.textContent = error.message || "Please try again.";
      submit.disabled = false;
      submit.textContent = methodButton(selectedProvider());
    }
  });

  paymentMethod?.addEventListener("change", updateFundingRequirements);
  updateFundingRequirements();

  document.getElementById("wallet-refresh")?.addEventListener("click", load);
  window.VerifyFlowWallet = { load };
  if (!panel.hidden) load();
})();
