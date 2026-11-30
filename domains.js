(() => {
  const form = document.getElementById("vf-domain-search");
  const input = document.getElementById("vf-domain-input");
  const extensionSelect = document.getElementById("vf-domain-extension");
  const submit = document.getElementById("vf-domain-submit");
  const status = document.getElementById("vf-domain-search-status");
  const result = document.getElementById("vf-domain-result");
  const catalogue = document.getElementById("vf-domain-catalogue");
  const purchasePanel = document.getElementById("vf-domain-purchase-panel");
  const purchaseForm = document.getElementById("vf-domain-purchase-form");
  const purchaseStatus = document.getElementById("vf-domain-purchase-status");
  const purchaseButton = document.getElementById("vf-domain-buy-submit");
  const transferForm = document.getElementById("vf-domain-transfer-form");
  const transferButton = document.getElementById("vf-domain-transfer-submit");
  const transferStatus = document.getElementById("vf-domain-transfer-status");
  const transferEstimate = document.getElementById("vf-domain-transfer-estimate");
  const transferGate = document.getElementById("vf-domain-transfer-gate");
  const transferDomainInput = transferForm.querySelector('[name="domain"]');
  let domainPrices = [];
  let selectedDomain = "";
  let selectedCheckoutKey = "";
  let domainOrderingEnabled = false;
  let purchaseDisabledMessage = "Domain registration is temporarily paused while VerifyFlow completes live payment and registrar launch checks.";
  const money = value => "$" + Number(value).toFixed(2);
  function domainExtensionRow(domain) {
    const value = String(domain || "").trim().toLowerCase();
    return domainPrices.filter(row => value.endsWith(String(row.tld || "").toLowerCase()))
      .sort((a, b) => String(b.tld || "").length - String(a.tld || "").length)[0] || null;
  }
  function registrationSupported(domain) {
    const row = domainExtensionRow(domain);
    return Boolean(row && row.registrationSupported === true && Number(row.retailRegistrationUsd) > 0);
  }
  const escapeHtml = value => String(value).replace(/[&<>"']/g, ch => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  }[ch]));
  function updatePurchaseState() {
    purchasePanel.hidden = !selectedDomain || !domainOrderingEnabled;
    if (!selectedDomain) return;
    purchaseStatus.textContent = domainOrderingEnabled ? "" : purchaseDisabledMessage;
    let notice = result.querySelector("[data-domain-order-notice]");
    if (!domainOrderingEnabled) {
      if (!notice) {
        notice = document.createElement("p");
        notice.className = "vf-domain-muted";
        notice.dataset.domainOrderNotice = "true";
        result.appendChild(notice);
      }
      notice.textContent = purchaseDisabledMessage;
    } else if (notice) notice.remove();
  }
  const DOMAIN_PRICE_CACHE_KEY = "verifyflow.domain-price-catalogue.v1";
  const MAX_SAVED_PRICE_AGE_MS = 7 * 24 * 60 * 60 * 1000;

  function readSavedPriceCatalogue() {
    try {
      const saved = JSON.parse(localStorage.getItem(DOMAIN_PRICE_CACHE_KEY) || "null");
      if (!saved || !Array.isArray(saved.items) || !saved.items.length ||
          !Number.isFinite(Number(saved.savedAt)) ||
          Date.now() - Number(saved.savedAt) > MAX_SAVED_PRICE_AGE_MS) return null;
      return saved;
    } catch { return null; }
  }

  function renderPriceCatalogue(data, stale = false) {
    const items = Array.isArray(data?.items) ? data.items : [];
    if (!items.length) throw new Error("The saved domain price catalogue is empty.");
    const usingSavedPrices = stale || data.priceDataStale === true;
    domainOrderingEnabled = !usingSavedPrices && data.orderingEnabled === true;
    purchaseDisabledMessage = usingSavedPrices
      ? "The saved domain price list is being refreshed. VerifyFlow must confirm live prices before checkout."
      : String(data.purchaseMessage || purchaseDisabledMessage);
    domainPrices = items;
    transferButton.disabled = !domainOrderingEnabled;
    transferGate.hidden = domainOrderingEnabled;
    transferGate.textContent = domainOrderingEnabled ? "" : purchaseDisabledMessage;
    transferButton.textContent = domainOrderingEnabled ? "Transfer with VerifyFlow wallet" : "Transfers temporarily paused";
    updatePurchaseState();

    const popularExtensions = [".com", ".net", ".org", ".xyz", ".co", ".io", ".ai", ".app", ".site", ".online", ".store", ".dev"];
    const extensionRows = items.filter(item => item.registrationSupported === true && Number(item.retailRegistrationUsd) > 0);
    const byTld = new Map(extensionRows.map(item => [String(item.tld).toLowerCase(), item]));
    const orderedTlds = [...popularExtensions.filter(tld => byTld.has(tld)), ...extensionRows.map(item => String(item.tld).toLowerCase()).filter(tld => !popularExtensions.includes(tld)).sort()];
    extensionSelect.innerHTML = '<option value="">Suggest popular</option>' + orderedTlds.map(tld => '<option value="' + escapeHtml(tld) + '">' + escapeHtml(tld) + '</option>').join("");
    const updatedAt = new Date(data.updatedAt || data.savedAt || Date.now());
    const updatedLabel = Number.isNaN(updatedAt.getTime()) ? "unknown date" : updatedAt.toLocaleString();
    catalogue.innerHTML = '<div class="vf-domain-table-wrap"><table class="vf-domain-table"><thead><tr><th>Extension</th><th>Registration / year</th><th>Renewal / year</th><th>Transfer</th></tr></thead><tbody>' +
      items.map(item => {
        const tld = String(item.tld || "").toLowerCase();
        const registration = item.registrationSupported === true && Number(item.retailRegistrationUsd) > 0
          ? money(item.retailRegistrationUsd) : "Not yet supported";
        const renewal = Number(item.retailRenewalUsd) > 0 ? money(item.retailRenewalUsd) : "Not yet supported";
        const transfer = item.transferSupported === true && Number(item.retailTransferUsd) > 0 ? money(item.retailTransferUsd) : "Not yet supported";
        const clickable = item.registrationSupported === true && Number(item.retailRegistrationUsd) > 0;
        return '<tr><td>' + (clickable ? '<button type="button" class="vf-domain-tld-choice" data-domain-extension="' + escapeHtml(tld) + '">' + escapeHtml(tld) + '</button>' : escapeHtml(tld)) + '</td><td>' + registration + '</td><td>' + renewal + '</td><td>' + transfer + '</td></tr>';
      }).join("") +
      '</tbody></table></div><p class="vf-domain-muted" data-domain-catalogue-note>' +
      (usingSavedPrices
        ? 'Showing saved prices from ' + escapeHtml(updatedLabel) + '. Live prices are being refreshed; checkout stays paused until they are confirmed.'
        : 'Showing ' + Number(data.count || items.length) + ' extensions. Tap an extension to select it for your search. Prices refreshed ' + escapeHtml(updatedLabel) + '.') +
      '</p>';
  }

  function loadSavedPriceCatalogue() {
    const saved = readSavedPriceCatalogue();
    if (!saved) return false;
    try { renderPriceCatalogue(saved, true); return true; }
    catch { return false; }
  }

  async function loadPrices() {
    const controller = new AbortController();
    // NameSilo has a 12000ms upstream timeout; allow the response to reach the browser before aborting.
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch("/api/domains/catalog", {
        cache: "default",
        headers: { Accept: "application/json" },
        signal: controller.signal
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok || !Array.isArray(data.items)) {
        throw new Error(data.error || "Live domain prices are temporarily unavailable.");
      }
      renderPriceCatalogue(data, data.priceDataStale === true);
      if (data.priceDataStale !== true) {
        try {
          localStorage.setItem(DOMAIN_PRICE_CACHE_KEY, JSON.stringify({
            ...data,
            savedAt: Date.now()
          }));
        } catch { /* Private browsing or full storage must not block the live catalogue. */ }
      }
    } catch (error) {
      if (!domainPrices.length) {
        if (!loadSavedPriceCatalogue()) {
          catalogue.textContent = error.name === "AbortError"
            ? "NameSilo is taking longer than expected. Please retry; domain prices were not changed."
            : error.message || "Live domain prices are temporarily unavailable. Please try again later.";
        }
      } else {
        const note = catalogue.querySelector("[data-domain-catalogue-note]");
        if (note) note.textContent = "The live price refresh did not complete. Showing the last saved catalogue; live prices must be confirmed before checkout.";
      }
    } finally {
      window.clearTimeout(timeout);
    }
  }
  catalogue.addEventListener("click", event => {
    const choice = event.target.closest("[data-domain-extension]");
    if (!choice) return;
    const current = String(input.value || "").trim().toLowerCase().replace(/^https?:\/\//, "").split(/[/?#]/)[0];
    const base = current.includes(".") ? current.slice(0, current.indexOf(".")) : current;
    input.value = base;
    extensionSelect.value = choice.dataset.domainExtension || "";
    input.focus();
    status.textContent = "Selected " + extensionSelect.value + ".";
    if (input.value.trim()) form.requestSubmit();
    else input.focus();
  });
  function updateTransferEstimate() {
    const domain = String(transferDomainInput.value || "").trim().toLowerCase();
    const item = domainPrices.filter(row => domain.endsWith(String(row.tld || "").toLowerCase()))
      .sort((a,b) => String(b.tld).length - String(a.tld).length)[0];
    const value = Number(item?.retailTransferUsd);
    transferEstimate.textContent = Number.isFinite(value) && value > 0
      ? "Estimated transfer price: " + money(value) + " USD before any applicable VAT. The server rechecks the final supplier price before charging."
      : "No transfer price is available for this extension yet. The transfer cannot proceed until NameSilo returns a verified price.";
  }
  transferDomainInput.addEventListener("input", updateTransferEstimate);
  transferForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (!domainOrderingEnabled) return;
    transferButton.disabled = true;
    transferStatus.textContent = "Checking transfer eligibility and confirming wallet payment…";
    const values = Object.fromEntries(new FormData(transferForm).entries());
    let receivedResponse = false;
    try {
      const response = await fetch("/api/domains/transfer", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          domain: values.domain,
          authCode: values.authCode,
          checkoutKey: crypto.randomUUID()
        })
      });
      receivedResponse = true;
      const data = await response.json().catch(() => ({}));
      transferForm.elements.authCode.value = "";
      if (!response.ok || !data.ok) {
        transferStatus.textContent = data.error || "The transfer could not be started.";
        if (response.status < 500) transferButton.disabled = false;
        else transferStatus.textContent += " Check your account orders before attempting again.";
        return;
      }
      transferStatus.textContent = (data.message || "Transfer request submitted.") + " Order " + data.orderNumber + ".";
      transferButton.disabled = true;
    } catch (error) {
      transferForm.elements.authCode.value = "";
      transferStatus.textContent = "We could not confirm the response. Check your VerifyFlow orders before retrying to avoid submitting a duplicate domain transfer.";
      transferButton.disabled = true;
    }
  });
  function renderSearchResults(results) {
    const rows = Array.isArray(results) ? results : [];
    if (!rows.length) {
      result.textContent = "No matching supported extensions could be checked. Choose another extension from the catalogue.";
      selectedDomain = "";
      updatePurchaseState();
      return;
    }
    result.innerHTML = '<div class="vf-domain-search-results">' + rows.map(row => {
      const available = row.status === "available";
      const label = available ? "Available" : row.status === "unavailable" ? "Already registered" : row.status === "invalid" ? "Invalid" : "Could not verify";
      const price = Number(row.retailPriceUsd || domainExtensionRow(row.domain)?.retailRegistrationUsd || row.supplierPriceUsd || 0);
      const priceLabel = price > 0 ? ' · VerifyFlow registration price: ' + money(price) + ' / first year' : '';
      return '<div class="vf-domain-search-option"><div><strong>' + escapeHtml(row.domain) + '</strong><div class="vf-domain-muted">' + label + priceLabel + '</div></div><button type="button" data-select-domain="' + escapeHtml(row.domain) + '"' + (available ? '' : ' disabled') + '>' + (available ? 'Choose domain' : 'Unavailable') + '</button></div>';
    }).join("") + '</div><p class="vf-domain-muted">Availability and price are rechecked at checkout. A search does not reserve a domain.</p>';
    selectedDomain = "";
    updatePurchaseState();
  }
  result.addEventListener("click", event => {
    const choice = event.target.closest("[data-select-domain]");
    if (!choice || choice.disabled) return;
    selectedDomain = choice.dataset.selectDomain || "";
    selectedCheckoutKey = selectedDomain ? crypto.randomUUID() : "";
    result.querySelectorAll("[data-select-domain]").forEach(button => {
      if (button === choice) { button.textContent = "Selected"; button.disabled = true; }
      else if (button.dataset.selectDomain && !button.disabled) button.textContent = "Choose domain";
    });
    updatePurchaseState();
    status.textContent = "Selected " + selectedDomain + ". Complete the registrant details below to continue.";
    purchasePanel.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const raw = input.value.trim().toLowerCase().replace(/^https?:\/\//, "").split(/[/?#]/)[0];
    const full = raw.includes(".") ? raw : (extensionSelect.value ? raw + extensionSelect.value : "");
    const requestName = full ? "" : raw;
    if (!full && !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(requestName)) {
      status.textContent = "Enter a valid domain name without spaces.";
      return;
    }
    const params = full ? "domain=" + encodeURIComponent(full) : "name=" + encodeURIComponent(requestName);
    const extensions = full ? [] : extensionSelect.value ? [extensionSelect.value] :
      [".com", ".net", ".org", ".xyz", ".co", ".io", ".ai", ".app", ".site", ".online", ".store", ".dev"];
    submit.disabled = true;
    status.textContent = full ? "Checking " + full + "…" : "Checking popular domain extensions…";
    result.textContent = "Checking live availability…";
    selectedDomain = "";
    updatePurchaseState();
    try {
      const requestSearch = async (tlds) => {
        const extensionList = tlds === extensions ? extensions.join(",") : tlds.join(",");
        const query = params + (tlds.length ? "&extensions=" + encodeURIComponent(extensionList) : "");
        const response = await fetch("/api/domains/search?" + query, { cache: "no-store", headers: { Accept: "application/json" } });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.ok) throw new Error(data.error || "NameSilo could not verify this search.");
        return data.results || (data.domain ? [data] : []);
      };
      let rows;
      try {
        rows = await requestSearch(extensions);
      } catch (batchError) {
        // Some registrar responses fail on multi-domain batches. Retry the
        // popular suggestions individually so a bare-name search still works.
        if (full || extensions.length < 2) throw batchError;
        status.textContent = "Checking popular extensions individually…";
        const settled = await Promise.allSettled(extensions.map(tld => requestSearch([tld])));
        rows = settled.flatMap(entry => entry.status === "fulfilled" ? entry.value : []);
        if (!rows.length) throw batchError;
      }
      renderSearchResults(rows);
      status.textContent = "Search completed. Choose an available domain to continue.";
    } catch (error) {
      result.textContent = error.message || "Domain availability could not be checked right now. Please try again.";
      status.textContent = "Domain search is temporarily unavailable. Please try again shortly.";
    } finally {
      submit.disabled = false;
    }
  });
  purchaseForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (!selectedDomain || !domainOrderingEnabled) return;
    purchaseButton.disabled = true;
    purchaseStatus.textContent = "Confirming price, availability and wallet payment…";
    const values = Object.fromEntries(new FormData(purchaseForm).entries());
    try {
      const response = await fetch("/api/domains/purchase", {
        method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ domain: selectedDomain, years: Number(values.years), checkoutKey: selectedCheckoutKey,
          contact: { firstName: values.firstName, lastName: values.lastName, address: values.address, city: values.city, state: values.state, postalCode: values.postalCode, country: values.country, email: values.email, phone: values.phone } })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Domain registration failed.");
      purchaseStatus.textContent = data.status === "completed" ? "Domain registered successfully. Order " + data.orderNumber + "." : "Payment received. Registrar confirmation is pending. Order " + data.orderNumber + ". Do not submit again.";
      purchaseButton.disabled = true;
    } catch (error) { purchaseStatus.textContent = error.message || "Domain registration could not be completed."; purchaseButton.disabled = false; }
  });
  updateTransferEstimate();
  // The renewal estimator is only loaded on the account renewal dashboard.
  // This optional hook must not stop the domain marketplace from loading.
  if (typeof updateRenewEstimate === "function") updateRenewEstimate();
  loadSavedPriceCatalogue();
  loadPrices();
  // Popular extension chips pick the extension for the next search.
  document.querySelectorAll(".vf-dhb-tld[data-tld]").forEach(chip => chip.addEventListener("click", event => {
    const value = "." + chip.dataset.tld;
    if (!extensionSelect || ![...extensionSelect.options].some(option => option.value === value)) return;
    event.preventDefault();
    extensionSelect.value = value;
    input?.focus();
    if (input?.value.trim()) form.requestSubmit?.();
  }));
  // Searches started from the home page arrive as ?domain=name or ?extension=.com
  try {
    const params = new URLSearchParams(window.location.search);
    const requested = String(params.get("domain") || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0].slice(0, 80);
    const extension = String(params.get("extension") || "").trim().toLowerCase();
    if (extension && extensionSelect && [...extensionSelect.options].some(option => option.value === extension)) extensionSelect.value = extension;
    if (requested && input) {
      input.value = requested;
      form.scrollIntoView({ block: "center" });
      if (typeof form.requestSubmit === "function") form.requestSubmit(); else submit?.click();
    } else if (extension && input) {
      form.scrollIntoView({ block: "center" });
      input.focus({ preventScroll: true });
    }
  } catch {}
})();

