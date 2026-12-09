"use strict";
(() => {
  const grid = document.getElementById("catalog-grid");
  const countryInput = document.getElementById("catalog-country");
  const searchInput = document.getElementById("catalog-search");
  if (!grid) return;

  let catalogue = null;
  let signedIn = false;
  let selected = null;

  let cloudzyCatalogue = null;
  const cloudzyAppDetails = new Map();
  const cloudzyAppsPromise = null;

  function ensureCloudzyAppDatalist() {
    if (!cloudzyCatalogue || !Array.isArray(cloudzyCatalogue.apps)) return;
    let list = document.getElementById("vf-cloudzy-app-options");
    if (!list) {
      list = document.createElement("datalist");
      list.id = "vf-cloudzy-app-options";
      document.body.appendChild(list);
    }
    list.innerHTML = cloudzyCatalogue.apps.map(app =>
      '<option value="' + esc(app.name) + '" label="' + esc((app.displayName || app.name) + " · " + (app.category || "Other")) + '"></option>'
    ).join("");
  }

  let cloudzyAppListSequence = 0;

  function renderCloudzyAppChoices(card, open = true) {
    const list = card?.querySelector("[data-cloudzy-app-list]");
    const input = card?.querySelector("[data-cloudzy-app]");
    if (!list || !input) return;
    const apps = Array.isArray(cloudzyCatalogue?.apps) ? cloudzyCatalogue.apps : [];
    const query = String(input.value || "").trim().toLowerCase();
    const matches = apps.filter(app => {
      const haystack = [app.displayName, app.name, app.category, app.description]
        .map(value => String(value || "").toLowerCase()).join(" ");
      return !query || haystack.includes(query);
    });
    if (!open) {
      list.hidden = true;
      input.setAttribute("aria-expanded", "false");
      return;
    }
    if (!matches.length) {
      list.innerHTML = '<div class="vf-cloudzy-app-empty">No matching applications. Try another search.</div>';
      list.hidden = false;
      input.setAttribute("aria-expanded", "true");
      return;
    }
    const groups = new Map();
    for (const app of matches) {
      const category = String(app.category || "Other").trim() || "Other";
      if (!groups.has(category)) groups.set(category, []);
      groups.get(category).push(app);
    }
    list.innerHTML = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([category, rows]) => {
      const choices = rows.sort((a, b) => String(a.displayName || a.name).localeCompare(String(b.displayName || b.name)))
        .map(app => '<button type="button" role="option" aria-selected="false" class="vf-cloudzy-app-option" data-cloudzy-app-choice="' + esc(app.name) + '">' +
          '<strong>' + esc(app.displayName || app.name) + '</strong>' +
          '<small>' + esc(app.description || app.name) + '</small></button>').join("");
      return '<section class="vf-cloudzy-app-group"><h4>' + esc(category) + ' <small>' + rows.length + '</small></h4>' + choices + '</section>';
    }).join("");
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
  }

  async function loadCloudzyCatalogue() {
    try {
      const response = await fetch("/api/cloudzy/catalog", { credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok || !Array.isArray(data.apps)) throw new Error("Cloudzy application catalogue unavailable");
      cloudzyCatalogue = data;
      ensureCloudzyAppDatalist();
      return true;
    } catch {
      cloudzyCatalogue = null;
      return false;
    }
  }

  async function getCloudzyAppDetails(name) {
    const keyName = String(name || "").trim();
    if (cloudzyAppDetails.has(keyName)) return cloudzyAppDetails.get(keyName);
    const response = await fetch("/api/cloudzy/app?name=" + encodeURIComponent(keyName), {
      credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok || !data.app) throw new Error(data.error || "Cloudzy application settings could not be loaded.");
    cloudzyAppDetails.set(keyName, data.app);
    return data.app;
  }

  function cloudzyParameterDefinitions(raw) {
    if (Array.isArray(raw)) return raw.filter(item => item && typeof item === "object");
    if (raw && typeof raw === "object") {
      return Object.entries(raw).map(([name, definition]) =>
        ({ name, ...(definition && typeof definition === "object" ? definition : { default: definition }) })
      );
    }
    return [];
  }

  function renderCloudzyParameters(card, app) {
    const wrap = card?.querySelector("[data-cloudzy-app-params]");
    if (!wrap) return;
    const definitions = cloudzyParameterDefinitions(app?.manifest?.params);
    wrap.dataset.appName = String(app?.name || "");
    if (!definitions.length) {
      wrap.innerHTML = '<small>No additional installation settings are required for this application.</small>';
      return;
    }
    wrap.innerHTML = definitions.map(definition => {
      const name = String(definition.name || definition.key || definition.id || "").trim();
      if (!name) return "";
      const label = String(definition.label || definition.title || name);
      const type = String(definition.type || "text").toLowerCase();
      const required = definition.required === true ? " required" : "";
      const value = definition.default ?? definition.defaultValue ?? "";
      const description = String(definition.description || definition.help || "");
      const options = Array.isArray(definition.options) ? definition.options : [];
      let control = "";
      if (type === "boolean" || type === "checkbox") {
        control = '<input type="checkbox" data-cloudzy-param-key="' + esc(name) + '" data-cloudzy-param-checkbox' + (value === true ? " checked" : "") + '>';
      } else if (type === "select" && options.length) {
        control = '<select data-cloudzy-param-key="' + esc(name) + '"' + required + '>' +
          (required ? '<option value="">Choose ' + esc(label) + '</option>' : '<option value="">Use default</option>') +
          options.map(option => {
            const optionValue = typeof option === "object" ? (option.value ?? option.id ?? option.name ?? option.label ?? "") : option;
            const optionLabel = typeof option === "object" ? (option.label ?? option.name ?? option.value ?? option.id ?? "") : option;
            return '<option value="' + esc(optionValue) + '"' + (String(optionValue) === String(value) ? " selected" : "") + '>' + esc(optionLabel) + '</option>';
          }).join("") + '</select>';
      } else {
        const inputType = ["password","email","number","url"].includes(type) ? type : "text";
        control = '<input type="' + inputType + '" data-cloudzy-param-key="' + esc(name) + '"' + required +
          ' value="' + esc(value) + '"' +
          (definition.placeholder ? ' placeholder="' + esc(definition.placeholder) + '"' : "") +
          (definition.min != null ? ' min="' + esc(definition.min) + '"' : "") +
          (definition.max != null ? ' max="' + esc(definition.max) + '"' : "") + '>';
      }
      return '<label class="catalog-duration">' + esc(label) + control +
        (description ? '<small>' + esc(description) + '</small>' : "") + '</label>';
    }).join("");
    if (!wrap.innerHTML) wrap.innerHTML = '<small>This application does not require additional settings.</small>';
  }

  async function refreshCloudzyAppCard(card) {
    const input = card?.querySelector("[data-cloudzy-app]");
    const status = card?.querySelector("[data-cloudzy-app-status]");
    const name = String(input?.value || "").trim();
    const wrap = card?.querySelector("[data-cloudzy-app-params]");
    if (!input || !wrap) return;
    input.setCustomValidity("");
    if (!name) {
      wrap.innerHTML = '<small>Leave blank to install the selected operating system only.</small>';
      wrap.dataset.appName = "";
      if (status) status.textContent = "";
      return;
    }
    const listed = cloudzyCatalogue?.apps?.find(app => app.name === name);
    if (!listed) {
      input.setCustomValidity("Choose an application from the Cloudzy catalogue suggestions.");
      wrap.innerHTML = "";
      if (status) status.textContent = "Choose an exact application from the suggestions.";
      return;
    }
    try {
      if (status) status.textContent = "Checking app compatibility and installation settings…";
      const app = await getCloudzyAppDetails(name);
      const plan = JSON.parse(card.dataset.productJson || "{}");
      const osId = String(card.querySelector("[data-rdp-os]")?.value || "");
      const supported = Array.isArray(app.supportedOsIds) ? app.supportedOsIds : listed.supportedOsIds;
      if ((Number(app.minRamMb || listed.minRamMb) > Number(plan.memoryMb || 0)) ||
          (Number(app.minVcpu || listed.minVcpu) > Number(plan.cpuCores || 0)) ||
          (Array.isArray(supported) && supported.length && !supported.includes(osId))) {
        input.setCustomValidity("This app is not compatible with the selected VPS resources or operating system.");
        wrap.innerHTML = "";
        if (status) status.textContent = "Choose a compatible VPS plan or operating system for this app.";
        return;
      }
      renderCloudzyParameters(card, app);
      if (status) status.textContent = app.displayName + " · " + (app.category || "Cloudzy app");
    } catch (error) {
      input.setCustomValidity(error.message || "Cloudzy could not load this app.");
      wrap.innerHTML = "";
      if (status) status.textContent = error.message || "Application details are unavailable.";
    }
  }

  async function readCloudzyAppSelection(card) {
    const input = card?.querySelector("[data-cloudzy-app]");
    const name = String(input?.value || "").trim();
    if (!name) return { applicationName: "", applicationParams: {}, applicationDisplayName: "" };
    const listed = cloudzyCatalogue?.apps?.find(app => app.name === name);
    if (!listed) {
      input?.setCustomValidity("Choose an application from the Cloudzy catalogue suggestions.");
      input?.reportValidity();
      return null;
    }
    const app = await getCloudzyAppDetails(name);
    const plan = JSON.parse(card.dataset.productJson || "{}");
    const osId = String(card.querySelector("[data-rdp-os]")?.value || "");
    const supported = Array.isArray(app.supportedOsIds) ? app.supportedOsIds : listed.supportedOsIds;
    if ((Number(app.minRamMb || listed.minRamMb) > Number(plan.memoryMb || 0)) ||
        (Number(app.minVcpu || listed.minVcpu) > Number(plan.cpuCores || 0)) ||
        (Array.isArray(supported) && supported.length && !supported.includes(osId))) {
      input.setCustomValidity("This app is not compatible with the selected VPS resources or operating system.");
      input.reportValidity();
      return null;
    }
    if (card.querySelector("[data-cloudzy-app-params]")?.dataset.appName !== name) renderCloudzyParameters(card, app);
    const params = {};
    const fields = [...(card.querySelectorAll("[data-cloudzy-param-key]") || [])];
    for (const field of fields) {
      const keyName = field.dataset.cloudzyParamKey;
      const value = field.hasAttribute("data-cloudzy-param-checkbox") ? field.checked : String(field.value || "").trim();
      if (field.required && !value) {
        field.setCustomValidity("Complete this required application setting.");
        field.reportValidity();
        return null;
      }
      field.setCustomValidity("");
      if (value !== "" && value !== false) params[keyName] = String(value);
    }
    input.setCustomValidity("");
    return { applicationName: name, applicationParams: params, applicationDisplayName: app.displayName || listed.displayName };
  }
  const checkoutReturnParams = new URLSearchParams(window.location.search);
  const requestedProductKey = checkoutReturnParams.get("selectProduct") || "";
  const requestedProductCategory = checkoutReturnParams.get("category") || "all";
  let requestedProductHandled = false;
  const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));
  const money = cents => {
    try { return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(cents) / 100); }
    catch { return "USD " + (Number(cents) / 100).toFixed(2); }
  };

  const billingCountryCodes = "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" ");
  const countryDisplayNames = typeof Intl.DisplayNames === "function"
    ? new Intl.DisplayNames(["en"], { type: "region" }) : null;
  const billingCountryOptions = billingCountryCodes.map(code => {
    const name = countryDisplayNames?.of(code) || code;
    return '<option value="' + esc(name) + '">' + esc(name) + '</option>';
  }).join("");
  
document.body.insertAdjacentHTML("beforeend", `
    <dialog id="vf-checkout-dialog" class="vf-checkout-dialog" aria-labelledby="vf-checkout-title">
      <form id="vf-checkout-form">
        <div class="vf-checkout-head"><div><span class="catalog-eyebrow">SECURE CHECKOUT</span><h2 id="vf-checkout-title">Review your order</h2></div><button type="button" id="vf-checkout-close" aria-label="Close checkout">×</button></div>
        <p id="vf-checkout-product" class="vf-checkout-product"></p>
        <p id="vf-checkout-vpn" role="note" hidden style="margin:10px 0;padding:12px 14px;border-radius:14px;border:1px solid #f5b942;background:rgba(245,185,66,.12);font-size:13px;line-height:1.5">⚠️ Using a number from another country? Turn on a <b>VPN or proxy set to that same country</b> before you request the code, and keep it on while you use the app. Without it, the SMS may arrive but the code may not work, or the app may disable the number. Example: for a Malaysia number, connect to a Malaysia VPN first.</p>
        <label class="catalog-duration vf-billing-country" for="vf-billing-country">Billing / service-use country<select id="vf-billing-country" name="billingCountry" autocomplete="country-name" required><option value="" selected disabled>Choose your billing country</option>${billingCountryOptions}</select></label>
        <div class="vf-checkout-price"><span>Estimated total</span><strong id="vf-checkout-price">—</strong></div>
        <p id="vf-checkout-tax-breakdown" class="vf-checkout-note">Choose your billing country to calculate applicable Nigerian VAT.</p>
        <label id="vf-export-service-confirm-wrap" class="vf-checkout-note" hidden><input id="vf-export-service-confirm" type="checkbox"> I confirm that I am a non-resident person outside Nigeria and this service is supplied to me outside Nigeria, not to a Nigerian permanent establishment.</label>
        <fieldset class="vf-payment-choice">
          <legend>Payment method</legend>
          <label><input type="radio" name="vf-payment-method" value="wallet" checked> <span>Pay from my VerifyFlow wallet <small id="vf-wallet-balance" class="vf-wallet-balance">Checking wallet balance…</small></span></label>
          <a href="/account?panel=wallet" class="account-text-link">Add funds to your wallet ↗</a>
        </fieldset>
        <p id="vf-checkout-tax-note" class="vf-checkout-note">Prices are shown before tax. Nigerian billing is subject to 7.5% VAT, added to the total. For supplies to a non-resident person outside Nigeria, Nigerian VAT is zero-rated only when the exported-service declaration above applies. Taxes or duties in the customer's country may still apply. Live supplier quotes are refreshed where required; VPS and RDP plans are manually fulfilled by VerifyFlow after payment.</p>
        <label id="vf-duration-wrap" class="catalog-duration" hidden>Rental period<select id="vf-duration-select"></select></label>
        <label id="vf-herosms-method-wrap" class="catalog-duration" hidden>Verification method<select id="vf-herosms-method-select"><option value="sms">SMS</option></select></label>
        <label id="vf-hlr-numbers-wrap" class="catalog-duration" hidden>Phone numbers for lookup<textarea id="vf-hlr-numbers" rows="4" placeholder="+2348012345678&#10;+447700900123" autocomplete="off"></textarea><small>Enter international-format numbers, one per line. Up to 100 numbers per order.</small></label>
        <p class="vf-checkout-note">All product orders are paid from your USD VerifyFlow wallet. Wallet deposits are not taxed at deposit time; applicable tax is calculated on the product or service purchase.</p>
        <p id="vf-checkout-message" class="vf-checkout-message" role="status" aria-live="polite"></p>
        <button id="vf-checkout-submit" class="vf-buy-button" type="submit">Pay from wallet</button>
      </form>
    </dialog>
  `);
  const dialog = document.getElementById("vf-checkout-dialog");
  const form = document.getElementById("vf-checkout-form");
  const billingCountryInput = document.getElementById("vf-billing-country");
  const exportServiceConfirm = document.getElementById("vf-export-service-confirm");
  const exportServiceConfirmWrap = document.getElementById("vf-export-service-confirm-wrap");
  const taxBreakdown = document.getElementById("vf-checkout-tax-breakdown");
  const message = document.getElementById("vf-checkout-message");
  const submit = document.getElementById("vf-checkout-submit");
  const walletBalanceLabel = document.getElementById("vf-wallet-balance");
  let walletBalanceMinor = null;
  async function refreshWalletBalance() {
    if (!signedIn) {
      walletBalanceLabel.textContent = "Sign in to use wallet funds.";
      walletBalanceMinor = null;
      return;
    }
    try {
      const response = await fetch("/api/wallet", { credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Wallet unavailable.");
      walletBalanceMinor = Number(data.wallet?.balanceMinor || 0);
      walletBalanceLabel.textContent = "Available: " + money(walletBalanceMinor);
    } catch {
      walletBalanceMinor = null;
      walletBalanceLabel.textContent = "Wallet balance could not be loaded. Refresh your account or reopen the wallet before checkout.";
    }
  }

  // The server decides whether VAT is charged (lib/vat.js) and reports it in the
  // catalogue as tax.vatCharged. The estimate, the wallet-balance check and the
  // amount actually charged must always agree, so nothing is assumed here.
  function vatChargedAtCheckout() {
    return catalogue?.tax?.vatCharged === true;
  }

  function renderEstimate(subtotal) {
    const base = Number(subtotal);
    const country = String(billingCountryInput?.value || "").trim();
    const isNigeria = /^nigeria$/i.test(country);
    if (!vatChargedAtCheckout()) {
      document.getElementById("vf-checkout-price").textContent = money(base);
      exportServiceConfirmWrap.hidden = true;
      if (exportServiceConfirm) exportServiceConfirm.required = false;
      const taxNote = document.getElementById("vf-checkout-tax-note");
      if (taxNote) taxNote.textContent = "Prices are shown in USD. VerifyFlow is not VAT-registered, so no VAT is added to your order. Taxes or duties in your own country may still apply. Live supplier quotes are refreshed where required; VPS and RDP plans are manually fulfilled by VerifyFlow after payment.";
      taxBreakdown.textContent = country
        ? "Subtotal " + money(base) + " · VAT " + money(0) + " · Total " + money(base)
        : "Choose your billing country to continue.";
      return { vat: 0, total: base };
    }
    const vat = isNigeria ? Math.round(base * 750 / 10000) : 0;
    const total = base + vat;
    document.getElementById("vf-checkout-price").textContent = money(total);
    exportServiceConfirmWrap.hidden = !country || isNigeria;
    if (!isNigeria && exportServiceConfirm) {
      exportServiceConfirm.required = false;
      if (!country) exportServiceConfirm.checked = false;
    }
    if (isNigeria) {
      taxBreakdown.textContent = "Subtotal " + money(base) + " · Nigeria VAT (7.5%) " + money(vat) + " · Total " + money(total);
    } else if (country) {
      taxBreakdown.textContent = "Nigerian VAT is 0% only for a qualifying supply to a non-resident person outside Nigeria after you confirm the declaration. Destination-country taxes may still apply.";
    } else {
      taxBreakdown.textContent = "Choose your billing country to calculate applicable Nigerian VAT.";
    }
    return { vat, total };
  }

  billingCountryInput.addEventListener("change", () => {
    if (exportServiceConfirm) exportServiceConfirm.checked = false;
    if (selected) renderEstimate(selected.estimate);
  });

  function key() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID().replaceAll("-", "");
    return "vf" + Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  }

  function visibleRows(category) {
    const section = catalogue?.sections?.[category];
    const rows = Array.isArray(section?.items) ? section.items : [];
    const query = String(searchInput?.value || "").trim().toLowerCase();
    const labels = { sms:"sms verification", rentals:"long-term numbers", esim:"esim data", proxies:"mobile proxies", dedicated:"dedicated numbers", marketing:"marketing services" };
    return query ? rows.filter(item => JSON.stringify(item).toLowerCase().includes(query) || (labels[category]||"").includes(query)) : rows;
  }

  function productDetails(category, item) {
    if (category === "sms") return { type: "sms_otp", id: item.id, available: item.available === true, price: item.priceCents, supportsVerificationMethods: item.supportsVerificationMethods === true };
    if (category === "rentals") { const durations = (item.durations || []).filter(x => Number.isSafeInteger(Number(x.priceCents)) && Number(x.priceCents) > 0).map(x => ({ days: Number(x.days), price: Number(x.priceCents) })); return { type: "long_term_number", id: item.id, available: item.available === true, price: Math.min(...durations.map(x => x.price)), durations }; }
    if (category === "esim") return { type: "esim", id: item.id, available: item.orderingEnabled !== false, price: item.priceCents };
    if (category === "hlr") return { type: "hlr_lookup", id: item.id, available: item.orderingEnabled !== false, price: item.priceCents };
    if (category === "proxies") return { type: "mobile_proxy", id: item.id, available: item.available !== false, price: item.priceCents, planType: String(item.type || "shared").toLowerCase() };
    if (category === "dedicated") return { type: "dedicated_number", id: item.id, available: item.inStock === true, price: item.priceCents };
    if (category === "marketing") return { type: "smm_service", id: item.id, available: true, price: item.pricePer1000Minor, min: item.min, max: item.max };
    if (category === "rdp") return { type: "rdp_server", id: item.id, available: item.orderingEnabled === true, price: item.priceCents };
    if (category === "hosting") return { type: "manual_service", id: item.id, available: item.orderingEnabled === true, price: item.priceCents };
    return null;
  }

  function renderButtons() {
    // Cards carry the exact catalogue row used to render them; checkout must
    // not depend on a second catalogue request completing successfully.
    const cards = [...grid.querySelectorAll(".catalog-item")];
    cards.forEach(card => {
      if (card.querySelector(".vf-buy-area")) return;
      const category = card.dataset.productCategory || "sms";
      const key = card.dataset.productKey || "";
      // Prefer the row embedded in the card that the customer actually sees.
      // The API seals product tokens with a fresh nonce on each response, so
      // looking up a card token in a second /api/catalog response can never be
      // reliable even when both responses contain the same supplier product.
      let item = null;
      try {
        if (card.dataset.productJson) item = JSON.parse(card.dataset.productJson);
      } catch { item = null; }
      if (!item) {
        item = visibleRows(category).find(row =>
          String(row.id??row.productId??row.country??row.title??row.name??row.full_title??"") === key
        );
      }
      if (!item) return;
      const product = productDetails(category, item);
      if (!product) {
        return;
      }
      if (!product.id || !Number.isSafeInteger(Number(product.price)) || Number(product.price) <= 0) return;
      const durations = product.durations || [];
      if (category === "rdp") {
        const regions = Array.isArray(item.regions) ? item.regions : [];
        const osTemplates = Array.isArray(item.osTemplates) ? item.osTemplates : [];
        const apps = Array.isArray(cloudzyCatalogue?.apps) ? cloudzyCatalogue.apps : [];
        const availableCycles = (Array.isArray(item.billingCycles) ? item.billingCycles : [])
          .filter(cycle => cycle && cycle.available === true && ["hourly","daily","weekly","monthly","quarterly","semi-annually","annually"].includes(String(cycle.billingCycle)));
        const preferredCycle = availableCycles.find(cycle => cycle.billingCycle === "monthly") || availableCycles[0];
        const cycleOptions = availableCycles.map(cycle => {
          const labels = { "semi-annually": "Semi-annual", "annually": "Annual" };
          const label = labels[cycle.billingCycle] || cycle.billingCycle.charAt(0).toUpperCase() + cycle.billingCycle.slice(1);
          return '<option value="' + esc(cycle.billingCycle) + '"' + (cycle === preferredCycle ? " selected" : "") + '>' + esc(label) + '</option>';
        }).join("");
        if (!regions.length || !osTemplates.length || !cycleOptions) return;
        const area = document.createElement("div");
        area.className = "vf-buy-area vf-rdp-buy-area";
        area.innerHTML = '<label>Server location<select data-rdp-region>' +
          regions.map((region,index) => '<option value="' + esc(region.id) + '"' + (index===0?" selected":"") + '>' + esc(region.name) + '</option>').join("") +
          '</select></label>' +
          '<label>Operating system<select data-rdp-os>' +
          osTemplates.map((os,index) => '<option value="' + esc(os.id) + '"' + (index===0?" selected":"") + '>' + esc(os.name) + '</option>').join("") +
          '</select></label>' +
          '<label>Billing cycle<select data-rdp-cycle>' + cycleOptions + '</select></label>' +
          '<label class="vf-cloudzy-app-label">One-Click App (optional)<input type="search" data-cloudzy-app autocomplete="off" placeholder="Search ' + esc(apps.length.toLocaleString()) + ' apps…" aria-autocomplete="list" aria-expanded="false"></label>' +
          '<div class="vf-cloudzy-app-list" data-cloudzy-app-list role="listbox" hidden></div>' +
          '<small data-cloudzy-app-status>' + (apps.length ? (cloudzyCatalogue?.appCatalogComplete === true
            ? apps.length.toLocaleString() + ' enabled applications are available across all returned categories.'
            : 'Cloudzy returned ' + Number(cloudzyCatalogue?.appCatalogReturned ?? apps.length).toLocaleString() + ' catalogue entries (' + apps.length.toLocaleString() + ' enabled). The total catalogue size is not confirmed.') + ' Search or browse the list; installation uses the same Cloudzy server workflow.' : 'The Cloudzy application catalogue is currently unavailable.') + '</small>' +
          '<div data-cloudzy-app-params><small>Leave blank to deploy the selected operating system only.</small></div>' +
          '<button class="vf-buy-button" type="button" data-vf-buy="true" data-product-type="rdp_server" data-product-id="' + esc(product.id) + '" data-product-name="' + esc(item.title || "Cloudzy Cloud Server") + '" data-product-price="' + esc(product.price) + '"' + (product.available ? "" : " disabled") + '>Continue to checkout →</button>';
        card.querySelector(".catalog-item-copy")?.appendChild(area);
        const appInput = area.querySelector("[data-cloudzy-app]");
        const appList = area.querySelector("[data-cloudzy-app-list]");
        if (appInput && appList) {
          appList.addEventListener("click", async event => {
            const choice = event.target.closest("[data-cloudzy-app-choice]");
            if (!choice) return;
            appInput.value = choice.dataset.cloudzyAppChoice || "";
            renderCloudzyAppChoices(card, false);
            await refreshCloudzyAppCard(card);
          });
          appInput.addEventListener("focus", () => renderCloudzyAppChoices(card, true));
          appInput.addEventListener("input", () => renderCloudzyAppChoices(card, true));
          appInput.addEventListener("keydown", event => {
            if (event.key === "Escape") {
              renderCloudzyAppChoices(card, false);
              return;
            }
            if (event.key === "Enter" && !appList.hidden) {
              const first = appList.querySelector("[data-cloudzy-app-choice]");
              if (first) {
                event.preventDefault();
                first.click();
              }
            }
          });
          appInput.addEventListener("blur", () => window.setTimeout(() => renderCloudzyAppChoices(card, false), 160));
        }
        area.querySelector("[data-rdp-os]")?.addEventListener("change", () => {
          if (appInput?.value) refreshCloudzyAppCard(card);
        });
        return;
      }
      if (category === "proxies") {
        let proxyOptions = [];
        try { proxyOptions = JSON.parse(card.dataset.proxyOptions || "[]"); } catch { proxyOptions = []; }
        if (proxyOptions.length > 0) {
          const shared = product.planType === "shared";
          const firstConfig = proxyOptions[0].proxyConfig || {};
          const setupOptions = item.proxySetup || proxyOptions[0].proxySetup || {};
          const countryRows = Array.isArray(setupOptions.countries) ? setupOptions.countries : [];
          const regionMap = setupOptions.regions && typeof setupOptions.regions === "object" ? setupOptions.regions : {};
          const cityMap = setupOptions.cities && typeof setupOptions.cities === "object" ? setupOptions.cities : {};
          const ispMap = setupOptions.isps && typeof setupOptions.isps === "object" ? setupOptions.isps : {};
          const regionRows = Object.values(regionMap).some(rows => Array.isArray(rows) && rows.length);
          const cityRows = Object.values(cityMap).some(rows => Array.isArray(rows) && rows.length);
          const ispRows = Object.values(ispMap).some(rows => Array.isArray(rows) && rows.length);
          const locationControls = countryRows.length
            ? '<div data-proxy-location class="vf-proxy-location-controls">' +
              '<label>Country / location<select data-proxy-country><option value="">Any available location</option>' +
              countryRows.map(row => '<option value="' + esc(row.id) + '">' + esc(row.label) + '</option>').join("") + '</select></label>' +
              (regionRows ? '<label>Region (optional)<select data-proxy-region><option value="">Any region</option></select></label>' : '') +
              (cityRows ? '<label>City (optional)<select data-proxy-city><option value="">Any city</option></select></label>' : '') +
              (ispRows ? '<label>Internet provider (optional)<select data-proxy-isp><option value="">Any provider</option></select></label>' : '') +
              '<small>Location is optional. Choosing a country, region, city or provider may change the live price.</small></div>'
            : "";
          const configControls = shared
            ? '<label>Traffic allowance (GB)<input type="number" min="1" max="1000" step="1" value="' + esc(firstConfig.traffic || 1) + '" data-proxy-traffic required></label>' + locationControls
            : '<label>Number of IPs<input type="number" min="1" max="100" step="1" value="' + esc(firstConfig.quantity || 1) + '" data-proxy-quantity required></label><label>Rental period (months)<input type="number" min="1" max="12" step="1" value="' + esc(firstConfig.period?.value || 1) + '" data-proxy-months required></label>' + locationControls;
          const area = document.createElement("div");
          area.className = "vf-buy-area vf-proxy-buy-area";
          area.innerHTML = '<label class="vf-rental-price">' + (shared ? 'Choose data package' : 'Choose plan') +
            '<select data-proxy-duration>' +
            proxyOptions.map((option,index) => {
              const size = Number(option.dataGb) > 0 ? option.dataGb + ' GB' : '';
              const days = Number(option.durationDays) || 0;
              const term = days ? days + ' days' : (option.period || 'Plan term');
              const label = shared ? size + (term ? ' · ' + term : '') : (option.planName || term);
              return '<option value="' + index + '">' + esc(label) + '</option>';
            }).join("") +
            '</select><small data-proxy-price-summary></small></label>' + configControls +
            '<button class="vf-buy-button" type="button" data-vf-buy="true" data-proxy-mode="' + (shared ? "traffic" : "static") + '" data-product-type="mobile_proxy" data-product-id="' +
            esc(proxyOptions[0].id) + '" data-product-name="' + esc(item.name || "Proxy service") +
            '" data-product-price="' + esc(proxyOptions[0].priceCents) + '">Continue to checkout →</button>';
          card.querySelector(".catalog-item-copy")?.appendChild(area);
          const select = area.querySelector("[data-proxy-duration]");
          const buy = area.querySelector("[data-vf-buy]");
          const rateLabel = card.querySelector(".catalog-price-row strong");
          const priceNote = card.querySelector(".catalog-price-row small");
          if (locationControls) {
            const countrySelect = area.querySelector("[data-proxy-country]");
            const regionSelect = area.querySelector("[data-proxy-region]");
            const citySelect = area.querySelector("[data-proxy-city]");
            const ispSelect = area.querySelector("[data-proxy-isp]");
            const fillChoices = (control, rows, placeholder) => {
              if (!control) return [];
              const previous = control.value;
              const options = Array.isArray(rows) ? rows : [];
              control.innerHTML = '<option value="">' + esc(placeholder) + '</option>' +
                options.map(row => '<option value="' + esc(row.id) + '">' + esc(row.label) + '</option>').join("");
              if (options.some(row => String(row.id) === previous)) control.value = previous;
              return options;
            };
            const refreshProxyLocationChoices = () => {
              const country = String(countrySelect?.value || "").toUpperCase();
              const regions = fillChoices(regionSelect, regionMap[country] || [], "Any region");
              const region = regions.find(row => row.id === regionSelect?.value);
              const allCities = Array.isArray(cityMap[country]) ? cityMap[country] : [];
              const cities = region ? allCities.filter(row => !row.region || row.region === region.id) : allCities;
              fillChoices(citySelect, cities, "Any city");
              const city = cities.find(row => row.id === citySelect?.value);
              const allowedIsps = city?.isps || region?.isps || null;
              const allIsps = Array.isArray(ispMap[country]) ? ispMap[country] : [];
              const isps = allowedIsps ? allIsps.filter(row => allowedIsps.includes(row.id)) : allIsps;
              fillChoices(ispSelect, isps, "Any provider");
            };
            countrySelect?.addEventListener("change", () => {
              if (regionSelect) regionSelect.value = "";
              if (citySelect) citySelect.value = "";
              if (ispSelect) ispSelect.value = "";
              refreshProxyLocationChoices();
              scheduleProxyQuote();
            });
            regionSelect?.addEventListener("change", () => {
              if (citySelect) citySelect.value = "";
              if (ispSelect) ispSelect.value = "";
              refreshProxyLocationChoices();
            });
            citySelect?.addEventListener("change", () => {
              if (ispSelect) ispSelect.value = "";
              refreshProxyLocationChoices();
            });
            refreshProxyLocationChoices();
          }
          const applyProxyTerm = () => {
            const option = proxyOptions[Number(select.value)] || proxyOptions[0];
            if (!option) return;
            const days = Number(option.durationDays) || 0;
            const durationLabel = days ? days + " days" : (option.period || "Selected term");
            const dataGb = Number(option.dataGb) || 0;
            const perGb = Number(option.pricePerGbCents || 0);
            const total = Number(option.priceCents || 0);
            buy.dataset.productId = option.id;
            buy.dataset.productPrice = String(total);
            buy.dataset.proxyConfig = JSON.stringify(option.proxyConfig || {});
            buy.dataset.productName = item.name || (shared ? "Rotating proxy" : "Static proxy");
            if (rateLabel) rateLabel.textContent = money(shared && perGb > 0 ? perGb : total);
            if (priceNote) priceNote.textContent = shared
              ? "PER GB · " + dataGb + " GB starting allowance · live quote"
              : "1 IP · " + durationLabel + " · live supplier quote";
            const summary = area.querySelector("[data-proxy-price-summary]");
            const discountNote = Number(option.discountPercent) > 0
              ? " · Save " + Number(option.discountPercent) + "% vs " + String(option.discountBasis || "the comparison package")
              : "";
            if (summary) summary.textContent = shared
              ? money(perGb) + " per GB starting allowance" + discountNote + ". Change the GB amount for a fresh quote."
              : money(total) + " for 1 IP / " + durationLabel + ". Change quantity or term for a fresh quote.";
          };
          let proxyQuoteTimer=null,proxyQuoteSequence=0;
          async function refreshProxyQuote(){
            const option=proxyOptions[Number(select.value)]||proxyOptions[0];
            if(!option)return;
            const config={...(option.proxyConfig||{})};
            if(shared){
              const traffic=Number(area.querySelector("[data-proxy-traffic]")?.value);
              if(!Number.isSafeInteger(traffic)||traffic<1||traffic>1000)return;
              config.traffic=traffic;
            }else{
              const quantity=Number(area.querySelector("[data-proxy-quantity]")?.value||1);
              const months=Number(area.querySelector("[data-proxy-months]")?.value||1);
              if(!Number.isSafeInteger(quantity)||quantity<1||quantity>100||!Number.isSafeInteger(months)||months<1||months>12)return;
              config.quantity=quantity;config.period={unit:"months",value:months};
            }
            const country=area.querySelector("[data-proxy-country]")?.value||"";
            const region=area.querySelector("[data-proxy-region]")?.value||"";
            const city=area.querySelector("[data-proxy-city]")?.value||"";
            const ispId=area.querySelector("[data-proxy-isp]")?.value||"";
            if(country)config.country=country;else delete config.country;
            if(region)config.region=region;else delete config.region;
            if(city)config.city=city;else delete config.city;
            if(ispId)config.ispId=ispId;else delete config.ispId;
            const sequence=++proxyQuoteSequence;
            buy.disabled=true;
            if(rateLabel)rateLabel.textContent="Updating…";
            if(priceNote)priceNote.textContent="Requesting a live supplier quote";
            const summary=area.querySelector("[data-proxy-price-summary]");
            if(summary)summary.textContent="Updating the price for your selected configuration…";
            try{
              const response=await fetch("/api/proxies/quote",{
                method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},
                body:JSON.stringify({productId:option.id,proxyConfig:config})
              });
              const quote=await response.json().catch(()=>({}));
              if(sequence!==proxyQuoteSequence)return;
              if(!response.ok||!quote.ok||!Number.isSafeInteger(Number(quote.priceCents))||Number(quote.priceCents)<=0)
                throw new Error(quote.error||"A live proxy price could not be confirmed.");
              const total=Number(quote.priceCents);
              buy.dataset.productId=option.id;
              buy.dataset.productPrice=String(total);
              buy.dataset.proxyConfig=JSON.stringify(config);
              buy.dataset.productName=(item.name||"Mobile proxy")+(shared?" · "+config.traffic+" GB":"");
              if(rateLabel)rateLabel.textContent=money(total);
              if(priceNote)priceNote.textContent=shared
                ? "TOTAL · "+config.traffic+" GB · live supplier quote"
                : "TOTAL · "+config.quantity+" IP · "+config.period.value+" month(s) · live quote";
              if(summary)summary.textContent=money(total)+" total for this configuration. Price confirmed by VerifyFlow.";
              buy.disabled=item.orderingEnabled!==true;
            }catch(error){
              if(sequence!==proxyQuoteSequence)return;
              if(rateLabel)rateLabel.textContent="Price unavailable";
              if(priceNote)priceNote.textContent="A fresh quote is required before checkout";
              if(summary)summary.textContent=error.message||"Could not refresh the proxy price.";
              buy.disabled=true;
            }
          }
          function scheduleProxyQuote(){
            if(proxyQuoteTimer)window.clearTimeout(proxyQuoteTimer);
            proxyQuoteTimer=window.setTimeout(refreshProxyQuote,350);
          }
          select.addEventListener("change",()=>{applyProxyTerm();scheduleProxyQuote();});
          area.querySelectorAll("[data-proxy-traffic],[data-proxy-quantity],[data-proxy-months],[data-proxy-country],[data-proxy-region],[data-proxy-city],[data-proxy-isp]").forEach(control=>{
            control.addEventListener("input",scheduleProxyQuote);
            control.addEventListener("change",scheduleProxyQuote);
          });
          applyProxyTerm();
          scheduleProxyQuote();
          return;
        }
      }
      if (category === "marketing") {
        const min = Number(product.min), max = Number(product.max);
        const area = document.createElement("div");
        area.className = "vf-buy-area vf-smm-buy-area";
        const platformKey = String(item.platform || item.name || "").toLowerCase();
        const linkExample = [["youtube", "https://www.youtube.com/watch?v=..."], ["instagram", "https://www.instagram.com/p/..."],
          ["facebook", "https://www.facebook.com/..."], ["twitter", "https://x.com/name/status/..."], ["telegram", "https://t.me/channel"],
          ["spotify", "https://open.spotify.com/track/..."], ["pinterest", "https://www.pinterest.com/pin/..."], ["threads", "https://www.threads.net/@name/post/..."],
          ["linkedin", "https://www.linkedin.com/posts/..."], ["twitch", "https://www.twitch.tv/name"], ["discord", "https://discord.gg/invite"],
          ["snapchat", "https://www.snapchat.com/add/name"], ["tiktok", "https://www.tiktok.com/@name/video/..."]]
          .find(([key]) => platformKey.includes(key))?.[1] || "https://...";
        area.innerHTML = '<label>Target profile or post URL<input type="url" data-smm-link required placeholder="' + esc(linkExample) + '"></label>' +
          '<label>Quantity (min ' + esc(min) + ' · max ' + esc(max) + ')<input type="number" data-smm-quantity min="' + esc(min) + '" max="' + esc(max) + '" step="1" value="' + esc(min) + '" required></label>' +
          '<div class="vf-smm-live-total" aria-live="polite"><span>Estimated total</span><strong data-smm-total>' + esc(money(Math.ceil(Number(product.price) * min / 1000))) + '</strong></div>' +
          '<button class="vf-buy-button" type="button" data-vf-buy="true" data-product-type="smm_service" data-product-id="' + esc(product.id) + '" data-product-name="' + esc(item.name || "Social media service") + '" data-product-price="' + esc(product.price) + '" data-min="' + esc(min) + '" data-max="' + esc(max) + '">Continue to checkout →</button>';
        card.querySelector(".catalog-item-copy")?.appendChild(area);
        const quantityInput = area.querySelector("[data-smm-quantity]");
        quantityInput.addEventListener("input", () => {
          const quantity = Number(quantityInput.value);
          const valid = Number.isSafeInteger(quantity) && quantity >= min && quantity <= max;
          const totalLabel=area.querySelector("[data-smm-total]");
          totalLabel.textContent = valid
            ? money(Math.ceil(Number(product.price) * quantity / 1000))
            : "Enter a quantity between " + min + " and " + max + ".";
        });
        return;
      }
      const cheapestDuration = durations.length ? durations.reduce((best, option) => option.price < best.price ? option : best, durations[0]) : null;
      const select = category === "rentals" && durations.length
        ? '<label class="vf-rental-price">Rental period<select aria-label="Choose rental period" data-rental-days>' + durations.map(option => '<option value="' + esc(option.days) + '"' + (option.days === cheapestDuration.days ? " selected" : "") + '>' + esc(option.days) + ' days</option>').join("") + '</select><small data-rental-selected-price>Selected period: ' + esc(money(cheapestDuration.price)) + ' for ' + esc(cheapestDuration.days) + ' days</small></label>'
        : "";
      const manualDetails = category === "hosting"
        ? (item.serverFamily && Array.isArray(item.osChoices) && Array.isArray(item.softwareChoices)
          ? '<div class="vf-manual-server-config" data-manual-server-config>' +
            '<label>Operating system<select data-manual-os required><option value="" selected disabled>Choose an operating system</option>' +
            item.osChoices.map(option => '<option value="' + esc(option.id) + '">' + esc(option.label) + '</option>').join("") +
            '</select></label>' +
            '<fieldset class="vf-manual-software"><legend>Applications &amp; software to install (optional)</legend>' +
            '<small>Choose up to eight free/open-source applications. Installation requests are checked during manual fulfilment.</small>' +
            '<div class="vf-manual-software-grid">' +
            item.softwareChoices.map(option => '<label><input type="checkbox" data-manual-software value="' + esc(option.id) + '"><span>' + esc(option.label) + '</span></label>').join("") +
            '</div></fieldset>' +
            '<label>Preferred server location (optional)<input type="text" data-manual-region maxlength="80" placeholder="e.g. Europe, United States, or no preference"></label>' +
            '<label>Additional setup notes (optional)<textarea data-manual-server-notes maxlength="500" rows="2" placeholder="Describe any extra setup requirements. Do not enter passwords or private keys."></textarea></label>' +
            '<small>VerifyFlow manually provisions these servers. Your OS and software choices are recorded with the order and checked against availability. Paid software or commercial control-panel licences are not included.</small>' +
            '</div>'
          : '<label>Domain name and setup details<textarea data-manual-service-details minlength="4" maxlength="2000" required rows="3" placeholder="Enter the domain name and the hosting or SSL setup you need. Do not include passwords."></textarea></label><small>VerifyFlow manually handles hosting and SSL fulfilment. SSL issuance and validation can take longer; Extended Validation may take up to 10 days.</small>')
        : "";
      const button = '<button class="vf-buy-button" type="button" data-vf-buy="true" ' +
        'data-product-type="' + esc(product.type) + '" data-product-id="' + esc(product.id) + '" ' +
        'data-product-name="' + esc(item.title || item.name || item.full_title || item.country || "VerifyFlow service") + '" ' +
        'data-product-price="' + esc(product.price) + '" data-herosms-methods="' + (product.supportsVerificationMethods ? "true" : "false") + '" data-duration-prices="' + esc(JSON.stringify(durations)) + '"' + (product.available && durations.length !== 0 || product.available && category !== "rentals" ? "" : " disabled") +
        '>Continue to checkout →</button>';
      card.querySelector(".catalog-item-copy")?.insertAdjacentHTML("beforeend", '<div class="vf-buy-area">' + select + manualDetails + button + '</div>');
      if (category === "rentals" && cheapestDuration) {
        const durationSelect = card.querySelector("[data-rental-days]");
        const updateRentalPrice = () => {
          const chosen = durations.find(option => option.days === Number(durationSelect.value));
          if (!chosen) return;
          const price = card.querySelector(".catalog-price-row strong");
          const note = card.querySelector(".catalog-price-row small");
          const selectedLabel = card.querySelector("[data-rental-selected-price]");
          if (price) price.textContent = money(chosen.price);
          if (note) note.textContent = "for " + chosen.days + " days";
          if (selectedLabel) selectedLabel.textContent = "Selected period: " + money(chosen.price) + " for " + chosen.days + " days";
        };
        durationSelect.addEventListener("change", updateRentalPrice);
        updateRentalPrice();
      }
    });
    tryOpenRequestedProduct();
  }

  function clearRequestedProductFromUrl() {
    const url = new URL(window.location.href);
    url.searchParams.delete("selectProduct");
    window.history.replaceState({}, "", url.pathname + url.search + url.hash);
  }

  function tryOpenRequestedProduct() {
    if (!requestedProductKey || requestedProductHandled) return;
    const card = [...grid.querySelectorAll(".catalog-item")].find(item =>
      item.dataset.productCategory === requestedProductCategory &&
      item.dataset.productKey === requestedProductKey
    );
    if (!card) return;
    requestedProductHandled = true;
    clearRequestedProductFromUrl();
    card.scrollIntoView({ behavior: "smooth", block: "center" });
    if (requestedProductCategory === "marketing") {
      const target = card.querySelector("[data-smm-link]");
      if (target) target.focus({ preventScroll: true });
      const status = document.getElementById("catalog-status");
      if (status) status.textContent = "Your selected service is ready. Add the public target link and quantity to continue to checkout.";
      return;
    }
    const buyButton = card.querySelector("[data-vf-buy]");
    if (buyButton && !buyButton.disabled) {
      buyButton.click();
    } else {
      const status = document.getElementById("catalog-status");
      if (status) status.textContent = "Your selected listing is currently unavailable. Choose another available option.";
    }
  }

  async function loadMarketingCatalogue() {
    try {
      const response = await fetch("/api/marketing-catalog", { credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.message || "Social media catalogue unavailable.");
      catalogue.sections = catalogue.sections || {};
      catalogue.sections.marketing = { ok: true, items: Array.isArray(data.items) ? data.items : [] };
    } catch {
      catalogue.sections = catalogue.sections || {};
      catalogue.sections.marketing = { ok: false, items: [] };
    }
    renderButtons();
  }

  async function loadCatalogue() {
    const country = String(countryInput?.value || "US").trim().toLowerCase();
    if (!/^[a-z]{2}$/.test(country)) return;
    if (countryInput) countryInput.disabled = false;
    try {
      // Shares the page's in-flight catalogue request instead of downloading it twice.
      const url = "/api/catalog?country=" + country;
      const store = window.__vfCatalogueRequests || (window.__vfCatalogueRequests = new Map());
      let entry = store.get(url);
      if (!entry || Date.now() - entry.at > 15000) {
        entry = { at: Date.now(), promise: fetch(url, { credentials: "same-origin", headers: { Accept: "application/json" } })
          .then(async r => ({ status: r.status, text: await r.text() })) };
        store.set(url, entry);
        entry.promise.catch(() => store.delete(url));
      }
      const shared = await entry.promise;
      const response = { ok: shared.status >= 200 && shared.status < 300 };
      const data = JSON.parse(shared.text);
      if (!response.ok || !data.sections) throw new Error("Catalogue unavailable");
      catalogue = data;
      await loadMarketingCatalogue();
      renderButtons();
    } catch {
      catalogue = null;
    }
  }

  const sessionReady = fetch("/api/auth/me", { credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } })
    .then(response => response.json()).then(data => { signedIn = Boolean(data.ok && data.user); }).catch(() => { signedIn = false; });

  function activateServiceCard(card) {
    if (!card) return;
    // Ensure the asynchronous checkout controls exist before trying to activate a card.
    try { renderButtons(); } catch {}
    const targetInput = card.querySelector("[data-smm-link]");
    if (targetInput) {
      targetInput.focus();
      targetInput.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    const openBuyDialog = () => {
      const smmLink = card.querySelector("[data-smm-link]");
      if (smmLink) {
        smmLink.focus();
        smmLink.scrollIntoView({ behavior: "smooth", block: "center" });
        return true;
      }
      const buyButton = card.querySelector("[data-vf-buy]");
      if (!buyButton) return false;
      if (buyButton.disabled) {
        const status = document.getElementById("catalog-status");
        if (status) status.textContent = "This option is currently unavailable. Please choose another available listing.";
        return true;
      }
      buyButton.click();
      return true;
    };
    if (openBuyDialog()) return;
    if (card.dataset.vfActivationPending === "true") return;
    card.dataset.vfActivationPending = "true";
    const status = document.getElementById("catalog-status");
    if (status) status.textContent = "Preparing secure options for this service…";
    let attempts = 0;
    const retry = () => {
      if (!card.isConnected) return;
      if (openBuyDialog()) {
        delete card.dataset.vfActivationPending;
        return;
      }
      attempts += 1;
      if (attempts >= 40) {
        delete card.dataset.vfActivationPending;
        if (status) status.textContent = "This listing is still loading. Refresh the catalogue and try again.";
        return;
      }
      window.setTimeout(retry, 125);
    };
    window.setTimeout(retry, 125);
  }

  grid.addEventListener("click", async event => {
    const cardAction = event.target.closest("[data-vf-card-open]");
    if (cardAction) {
      event.preventDefault();
      activateServiceCard(cardAction.closest(".catalog-item"));
      return;
    }
    let button = event.target.closest("[data-vf-buy]");
    if (!button) {
      const cardTile = event.target.closest(".catalog-item");
      if (!cardTile || event.target.closest("button,a,input,select,textarea,label")) return;
      activateServiceCard(cardTile);
      return;
    }
    if (button.disabled || button.dataset.vfOpening === "true") return;
    button.dataset.vfOpening = "true";
    await sessionReady;
    if (!signedIn) {
      const card = button.closest(".catalog-item");
      const returnUrl = new URL("/dashboard", window.location.origin);
      returnUrl.searchParams.set("category", card?.dataset.productCategory || "all");
      if (card?.dataset.productKey) returnUrl.searchParams.set("selectProduct", card.dataset.productKey);
      if (countryInput?.value) returnUrl.searchParams.set("country", countryInput.value);
      returnUrl.hash = "catalogue";
      const accountUrl = new URL("/account", window.location.origin);
      accountUrl.searchParams.set("returnTo", returnUrl.pathname + returnUrl.search + returnUrl.hash);
      window.location.assign(accountUrl.toString());
      return;
    }
    const card = button.closest(".catalog-item");
    const productType = button.dataset.productType;
    let smmTargetUrl = "", smmQuantity = 0, manualServiceDetails = "", manualServerOptions = null;
    if (productType === "smm_service") {
      const linkInput = card?.querySelector("[data-smm-link]");
      const quantityInput = card?.querySelector("[data-smm-quantity]");
      if (!linkInput?.reportValidity() || !quantityInput?.reportValidity()) return;
      try {
        const target = new URL(linkInput.value.trim());
        if (!["https:", "http:"].includes(target.protocol)) throw new Error("invalid");
        smmTargetUrl = target.toString();
      } catch {
        linkInput.setCustomValidity("Enter a valid public profile or content URL.");
        linkInput.reportValidity();
        linkInput.addEventListener("input", () => linkInput.setCustomValidity(""), { once: true });
        return;
      }
      smmQuantity = Number(quantityInput.value);
      if (!Number.isSafeInteger(smmQuantity) || smmQuantity < Number(button.dataset.min) || smmQuantity > Number(button.dataset.max)) {
        quantityInput.setCustomValidity("Choose a quantity within the supplier limits.");
        quantityInput.reportValidity();
        quantityInput.addEventListener("input", () => quantityInput.setCustomValidity(""), { once: true });
        return;
      }
    }
    if (productType === "manual_service") {
      const serverConfig = card?.querySelector("[data-manual-server-config]");
      if (serverConfig) {
        const osInput = serverConfig.querySelector("[data-manual-os]");
        if (!osInput?.reportValidity()) return;
        const softwareIds = [...serverConfig.querySelectorAll("[data-manual-software]:checked")]
          .map(input => String(input.value || ""));
        if (softwareIds.length > 8) {
          message.textContent = "Choose no more than eight applications.";
          return;
        }
        manualServerOptions = {
          osId: String(osInput.value || ""),
          softwareIds,
          preferredRegion: String(serverConfig.querySelector("[data-manual-region]")?.value || "").trim(),
          notes: String(serverConfig.querySelector("[data-manual-server-notes]")?.value || "").trim()
        };
      } else {
        const detailsInput = card?.querySelector("[data-manual-service-details]");
        if (!detailsInput?.reportValidity()) return;
        manualServiceDetails = String(detailsInput.value || "").trim();
      }
    }
    let cloudzyAppSelection = { applicationName: "", applicationParams: {}, applicationDisplayName: "" };
    if (productType === "rdp_server") {
      try {
        const appSelection = await readCloudzyAppSelection(card);
        if (!appSelection) {
          delete button.dataset.vfOpening;
          return;
        }
        cloudzyAppSelection = appSelection;
      } catch (error) {
        message.textContent = error.message || "Cloudzy application settings could not be verified.";
        delete button.dataset.vfOpening;
        return;
      }
    }
    selected = {
      productType,
      productId: button.dataset.productId,
      productName: button.dataset.productName || "VerifyFlow service",
      estimate: productType === "smm_service"
        ? Math.ceil(Number(button.dataset.productPrice) * smmQuantity / 1000)
        : Number(button.dataset.productPrice),
      unitPrice: Number(button.dataset.productPrice),
      targetUrl: smmTargetUrl,
      quantity: smmQuantity,
      durationPrices: JSON.parse(button.dataset.durationPrices || "[]"),
      checkoutKey: key(),
      serviceDetails: manualServiceDetails,
      manualServerOptions,
      durationDays: Number(card?.querySelector("[data-rental-days]")?.value || 0),
      supportsVerificationMethods: button.dataset.herosmsMethods === "true",
      verificationType: "sms",
      ...(productType === "rdp_server" ? {
        region: String(card?.querySelector("[data-rdp-region]")?.value || ""),
        osTemplateId: String(card?.querySelector("[data-rdp-os]")?.value || ""),
        billingCycle: String(card?.querySelector("[data-rdp-cycle]")?.value || "monthly"),
        applicationName: cloudzyAppSelection.applicationName,
        applicationParams: cloudzyAppSelection.applicationParams,
        applicationDisplayName: cloudzyAppSelection.applicationDisplayName
      } : {}),
      ...(productType === "mobile_proxy" ? {
        proxyConfig: (() => {
          let config = {};
          try { config = JSON.parse(button.dataset.proxyConfig || "{}"); } catch { config = {}; }
          if (button.dataset.proxyMode === "traffic") config.traffic = Number(card?.querySelector("[data-proxy-traffic]")?.value || config.traffic || 1);
          else {
            config.quantity = Number(card?.querySelector("[data-proxy-quantity]")?.value || config.quantity || 1);
            config.period = { unit: "months", value: Number(card?.querySelector("[data-proxy-months]")?.value || config.period?.value || 1) };
          }
          const country = String(card?.querySelector("[data-proxy-country]")?.value || "").trim();
          const region = String(card?.querySelector("[data-proxy-region]")?.value || "").trim();
          const city = String(card?.querySelector("[data-proxy-city]")?.value || "").trim();
          const ispId = String(card?.querySelector("[data-proxy-isp]")?.value || "").trim();
          if (country) config.country = country;
          else { delete config.country; delete config.region; delete config.city; delete config.ispId; }
          if (region) config.region = region; else delete config.region;
          if (city) config.city = city; else delete config.city;
          if (ispId) config.ispId = ispId; else delete config.ispId;
          return config;
        })()
      } : {})
    };
    if (productType === "smm_service") selected.productName += " · " + smmQuantity.toLocaleString() + " units";
    const hlrWrap = document.getElementById("vf-hlr-numbers-wrap");
    const hlrInput = document.getElementById("vf-hlr-numbers");
    hlrWrap.hidden = selected.productType !== "hlr_lookup";
    hlrInput.value = "";
    if (selected.productType === "long_term_number") {
      const chosen = selected.durationPrices.find(item => item.days === selected.durationDays);
      if (chosen) selected.estimate = chosen.price;
    }
    document.getElementById("vf-checkout-product").textContent = selected.productName;
    renderEstimate(selected.estimate);
    message.textContent = "";
    const wrap = document.getElementById("vf-duration-wrap");
    const select = document.getElementById("vf-duration-select");
    if (selected.productType === "long_term_number") {
      const days = [...(card?.querySelectorAll("[data-rental-days] option") || [])].map(option => option.value);
      select.innerHTML = days.map(day => '<option value="' + esc(day) + '">' + esc(day) + ' days</option>').join("");
      select.value = String(selected.durationDays || days[0] || "");
      wrap.hidden = false;
    } else {
      select.innerHTML = "";
      wrap.hidden = true;
    }
    const methodWrap = document.getElementById("vf-herosms-method-wrap");
    const methodSelect = document.getElementById("vf-herosms-method-select");
    methodWrap.hidden = !selected.supportsVerificationMethods;
    methodSelect.innerHTML = '<option value="sms">SMS · checking options…</option>';
    selected.heroSmsMethods = [];
    selected.heroSmsOffersReady = !selected.supportsVerificationMethods;
    methodSelect.disabled = false;
    if (selected.supportsVerificationMethods) {
      methodWrap.hidden = false;
      methodSelect.innerHTML = '<option value="">Loading available methods…</option>';
      const activeSelection = selected;
      fetch("/api/herosms/offers?productId=" + encodeURIComponent(selected.productId), { credentials: "same-origin", cache: "no-store" })
        .then(async response => {
          const data = await response.json().catch(() => ({}));
          if (!response.ok || !data.ok || !Array.isArray(data.methods) || !data.methods.length) {
            throw new Error(data.error || "No verification methods are currently available.");
          }
          if (selected !== activeSelection) return;
          selected.heroSmsMethods = data.methods;
          selected.heroSmsOffersReady = true;
          methodSelect.innerHTML = data.methods.map(method =>
            '<option value="' + esc(method.type) + '">' + esc(method.label) + ' · ' + esc(money(method.priceCents)) + '</option>'
          ).join("");
          selected.verificationType = methodSelect.value;
          selected.estimate = Number(data.methods[0].priceCents);
          renderEstimate(selected.estimate);
          message.textContent = "";
        })
        .catch(error => {
          if (selected !== activeSelection) return;
          selected.heroSmsOffersReady = false;
          methodSelect.disabled = true;
          methodSelect.innerHTML = '<option value="">Verification options unavailable</option>';
          message.textContent = (error.message || "Could not load HeroSMS verification options.") + " Please close checkout and refresh the catalogue before paying.";
        });
    }
    if (selected.productType === "rdp_server") {
      try {
        const quoteResponse = await fetch("/api/cloudzy/quote", {
          method: "POST", credentials: "same-origin", cache: "no-store",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ productId: selected.productId, region: selected.region, osTemplateId: selected.osTemplateId, billingCycle: selected.billingCycle, applicationName: selected.applicationName, applicationParams: selected.applicationParams })
        });
        const quote = await quoteResponse.json().catch(() => ({}));
        if (!quoteResponse.ok || !quote.ok || !Number.isSafeInteger(Number(quote.priceCents))) throw new Error(quote.error || "The RDP configuration could not be priced. Refresh and try again.");
        selected.estimate = Number(quote.priceCents);
        selected.expectedPriceCents = Number(quote.priceCents);
        selected.productName += " · " + quote.regionName + " · " + quote.osTemplateName + (quote.applicationDisplayName ? " · " + quote.applicationDisplayName : "") + " · " + (quote.billingCycleLabel || selected.billingCycle);
        document.getElementById("vf-checkout-product").textContent = selected.productName;
        renderEstimate(selected.estimate);
      } catch (error) {
        message.textContent = error.message || "The RDP quote could not be confirmed.";
        delete button.dataset.vfOpening;
        return;
      }
    }
    if (selected.productType === "mobile_proxy") {
      const trafficBased = selected.proxyConfig && selected.proxyConfig.traffic != null;
      const traffic = Number(selected.proxyConfig?.traffic);
      const quantity = Number(selected.proxyConfig?.quantity);
      const months = Number(selected.proxyConfig?.period?.value);
      if (trafficBased && (!Number.isSafeInteger(traffic) || traffic < 1 || traffic > 1000)) {
        message.textContent = "Choose a whole-number traffic allowance from 1 to 1,000 GB.";
        return;
      }
      if (!trafficBased && (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100 ||
          !Number.isSafeInteger(months) || months < 1 || months > 12)) {
        message.textContent = "Choose a quantity from 1 to 100 and a rental period from 1 to 12 months.";
        return;
      }
      submit.disabled = true;
      submit.textContent = "Checking live proxy price…";
      try {
        const response = await fetch("/api/proxies/quote", {
          method: "POST", credentials: "same-origin", cache: "no-store",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ productId: selected.productId, proxyConfig: selected.proxyConfig })
        });
        const quote = await response.json().catch(() => ({}));
        if (!response.ok || !quote.ok || !Number.isSafeInteger(Number(quote.priceCents))) {
          throw new Error(quote.error || "The proxy price could not be confirmed.");
        }
        selected.expectedPriceCents = Number(quote.priceCents);
        selected.estimate = selected.expectedPriceCents;
        selected.productName = quote.productName || selected.productName;
        document.getElementById("vf-checkout-product").textContent = selected.productName;
        renderEstimate(selected.estimate);
      } catch (error) {
        message.textContent = error.message || "The proxy quote failed. No payment has been started.";
        submit.disabled = false;
        submit.textContent = "Continue to secure payment ↗";
        return;
      }
      submit.disabled = false;
      submit.textContent = "Continue to secure payment ↗";
    }
    // Numbers from another country need a VPN/proxy for that country, or codes may fail.
    const vpnNote = document.getElementById("vf-checkout-vpn");
    if (vpnNote) vpnNote.hidden = !["sms_otp", "long_term_number", "dedicated_number"].includes(selected.productType);
    dialog.showModal();
    // Do not hold the checkout modal open while the wallet API responds.
    refreshWalletBalance();
    delete button.dataset.vfOpening;
  });

  grid.addEventListener("keydown", event => {
    const tile = event.target.closest(".catalog-item[tabindex='0']");
    if (!tile || event.target !== tile || !["Enter"," "].includes(event.key)) return;
    event.preventDefault();
    activateServiceCard(tile);
  });

  document.getElementById("vf-duration-select").addEventListener("change", event => {
    if (!selected || selected.productType !== "long_term_number") return;
    selected.durationDays = Number(event.target.value);
    const chosen = selected.durationPrices.find(item => item.days === selected.durationDays);
    if (chosen) {
      selected.estimate = chosen.price;
      renderEstimate(chosen.price);
    }
  });
  function resetCheckoutAfterCancel() {
    selected = null;
    form.reset();
    message.textContent = "";
    submit.disabled = false;
    submit.textContent = "Continue to secure payment ↗";
    document.getElementById("vf-duration-wrap").hidden = true;
    document.getElementById("vf-herosms-method-wrap").hidden = true;
  }
  document.getElementById("vf-checkout-close").addEventListener("click", () => {
    dialog.close();
    resetCheckoutAfterCancel();
  });
  // Mobile browsers may restore this page from the back-forward cache after
  // the customer cancels at Squad. Clear the stale in-flight submit state.
  window.addEventListener("pageshow", event => {
    if (!event.persisted) return;
    if (dialog.open) dialog.close();
    resetCheckoutAfterCancel();
  });
  document.getElementById("vf-herosms-method-select").addEventListener("change", event => {
    if (!selected) return;
    selected.verificationType = event.target.value;
    const chosen = (selected.heroSmsMethods || []).find(method => method.type === selected.verificationType);
    if (chosen) {
      selected.estimate = Number(chosen.priceCents);
      renderEstimate(selected.estimate);
    }
  });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!selected) return;
    if (selected.supportsVerificationMethods && !selected.heroSmsOffersReady) {
      message.textContent = "HeroSMS verification options have not loaded. Please refresh the catalogue and try again; no payment has been started.";
      return;
    }
    submit.disabled = true;
    submit.textContent = "Preparing secure checkout…";
    message.textContent = "";
    const billingCountry = String(billingCountryInput?.value || "").trim();
    const exportServiceConfirmed = exportServiceConfirm?.checked === true;
    if (!billingCountry || !/^[\p{L}][\p{L} .’'()-]{1,78}$/u.test(billingCountry)) {
      billingCountryInput?.setCustomValidity("Enter the country for your billing address.");
      billingCountryInput?.reportValidity();
      submit.disabled = false;
      submit.textContent = "Pay from wallet";
      return;
    }
    billingCountryInput.setCustomValidity("");
    // Nigerian VAT is not collected for this account while it is configured as not VAT-registered.
    // The server remains authoritative and rejects VAT/configuration conflicts.
    if (selected.productType === "hlr_lookup") {
      const rawNumbers = String(document.getElementById("vf-hlr-numbers")?.value || "");
      const numbers = rawNumbers.split(/[\r\n,;]+/).map(value => value.trim()).filter(Boolean);
      if (!numbers.length || numbers.length > 100 || numbers.some(number => !/^\+?[1-9]\d{5,14}$/.test(number))) {
        message.textContent = "Enter 1–100 valid international phone numbers, one per line.";
        submit.disabled = false;
        submit.textContent = "Continue to payment ↗";
        document.getElementById("vf-hlr-numbers")?.focus();
        return;
      }
      if (new Set(numbers).size !== numbers.length) {
        message.textContent = "Remove duplicate phone numbers before continuing.";
        submit.disabled = false;
        submit.textContent = "Continue to payment ↗";
        document.getElementById("vf-hlr-numbers")?.focus();
        return;
      }
      selected.phoneNumbers = numbers;
      selected.estimate = Number(selected.unitPrice || selected.estimate) * numbers.length;
      renderEstimate(selected.estimate);
    }
    const paymentMethod = form.querySelector('input[name="vf-payment-method"]:checked')?.value || "wallet";
    if (paymentMethod === "wallet" && walletBalanceMinor != null && walletBalanceMinor < renderEstimate(selected.estimate).total) {
      message.textContent = "Your wallet balance is too low to cover this order. Please add funds to your wallet and try again.";
      submit.disabled = false;
      submit.textContent = "Continue to payment ↗";
      return;
    }
    const payload = {
      checkoutKey: selected.checkoutKey,
      productType: selected.productType,
      productId: selected.productId,
      paymentMethod,
      billingCountry,
      exportServiceConfirmed,
      ...(selected.supportsVerificationMethods ? { verificationType: selected.verificationType || "sms" } : {})
    };
    if (selected.productType === "long_term_number") payload.durationDays = Number(document.getElementById("vf-duration-select").value);
    if (selected.productType === "smm_service") {
      payload.targetUrl = selected.targetUrl;
      payload.quantity = selected.quantity;
    }
    if (selected.productType === "hlr_lookup") payload.phoneNumbers = selected.phoneNumbers;
    if (selected.productType === "manual_service") {
      if (selected.manualServerOptions) payload.serverOptions = selected.manualServerOptions;
      else payload.serviceDetails = selected.serviceDetails;
    }
    if (selected.productType === "rdp_server") {
      payload.region = selected.region;
      payload.osTemplateId = selected.osTemplateId;
      payload.billingCycle = selected.billingCycle || "monthly";
      payload.applicationName = selected.applicationName || "";
      payload.applicationParams = selected.applicationParams || {};
      payload.expectedPriceCents = selected.expectedPriceCents;
    }
    if (selected.productType === "mobile_proxy") {
      payload.proxyConfig = selected.proxyConfig;
      payload.expectedPriceCents = selected.expectedPriceCents;
    }
    // The server never charges more than the price shown here.
    if ((["sms_otp", "long_term_number", "dedicated_number"].includes(selected.productType) || ["smm_service", "manual_service"].includes(selected.productType)) &&
        Number.isSafeInteger(Number(selected.estimate)) && Number(selected.estimate) > 0) {
      payload.expectedPriceCents = Number(selected.estimate);
    }
    try {
      const response = await fetch("/api/orders/create", {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 401) { window.location.href = "/account"; return; }
      if (!response.ok || !data.ok) {
        if (response.status === 502) selected.checkoutKey = key();
        if (response.status === 409 && data.code === "PRICE_CHANGED" && Number.isSafeInteger(Number(data.priceCents))) {
          // Show the new live price; the customer confirms by tapping pay again.
          selected.estimate = Number(data.priceCents);
          renderEstimate(selected.estimate);
        }
        throw new Error(data.error || "Secure checkout could not be prepared.");
      }
      if (data.walletPaid && data.refunded) {
        message.textContent = data.message || "This number is temporarily unavailable. Your money is back in your wallet. Please try again in 5 minutes.";
        await refreshWalletBalance();
        selected.checkoutKey = key();
        submit.disabled = false;
        submit.textContent = "Try again in 5 minutes";
        return;
      }
      if (data.walletPaid) {
        message.textContent = "Paid from your wallet. Your order " + (data.orderNumber || "") + " has been created.";
        submit.textContent = "Paid from wallet ✓";
        submit.disabled = true;
        await refreshWalletBalance();
        window.setTimeout(() => window.location.assign("/account?panel=orders"), 900);
        return;
      }
      window.location.assign(data.checkoutUrl);
    } catch (error) {
      message.textContent = error.message || "Please try again.";
      submit.disabled = false;
      submit.textContent = "Try wallet payment again";
    }
  });

  const observer = new MutationObserver(() => renderButtons());
  observer.observe(grid, { childList: true });
  // The VPN/proxy notice is shown with phone-number products only.
  const vpnNotice = document.getElementById("otp-vpn-notice");
  document.querySelectorAll("[data-catalog-tab]").forEach(tab => tab.addEventListener("click", () => {
    window.setTimeout(renderButtons, 0);
    if (vpnNotice) vpnNotice.style.display = ["all", "sms", "rentals", "dedicated"].includes(tab.dataset.catalogTab) ? "flex" : "none";
  }));
  searchInput?.addEventListener("input", () => window.setTimeout(renderButtons, 0));
  document.getElementById("vf-dash-search")?.addEventListener("input", () => window.setTimeout(renderButtons, 0));
  countryInput?.addEventListener("change", loadCatalogue);
  document.getElementById("catalog-refresh")?.addEventListener("click", () => window.setTimeout(loadCatalogue, 300));
  loadCatalogue();
})();
