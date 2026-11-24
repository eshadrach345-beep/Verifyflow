(() => {
  const form = document.getElementById("vf-domain-search");
  const input = document.getElementById("vf-domain-input");
  const submit = document.getElementById("vf-domain-submit");
  const status = document.getElementById("vf-domain-search-status");
  const result = document.getElementById("vf-domain-result");
  const catalogue = document.getElementById("vf-domain-catalogue");
  const purchasePanel = document.getElementById("vf-domain-purchase-panel");
  const purchaseForm = document.getElementById("vf-domain-purchase-form");
  const purchaseStatus = document.getElementById("vf-domain-purchase-status");
  const purchaseButton = document.getElementById("vf-domain-buy-submit");
  let selectedDomain = "";
  let selectedCheckoutKey = "";
  let domainOrderingEnabled = false;
  let purchaseDisabledMessage = "Domain registration is temporarily paused while VerifyFlow completes live payment and registrar launch checks.";
  const money = value => "$" + Number(value).toFixed(2);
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
  async function loadPrices() {
    try {
      const response = await fetch("/api/domains/catalog", { cache: "no-store", headers: { Accept: "application/json" } });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok || !Array.isArray(data.items)) throw new Error("Live domain prices are temporarily unavailable. Please try again later.");
      domainOrderingEnabled = data.orderingEnabled === true;
      purchaseDisabledMessage = String(data.purchaseMessage || purchaseDisabledMessage);
      updatePurchaseState();
      catalogue.innerHTML = '<div class="vf-domain-table-wrap"><table class="vf-domain-table"><thead><tr><th>Extension</th><th>Registration / year</th><th>Renewal / year</th><th>Transfer</th></tr></thead><tbody>' +
        data.items.map(item => '<tr><td>' + escapeHtml(item.tld) + '</td><td>' + money(item.retailRegistrationUsd) + '</td><td>' + (item.retailRenewalUsd == null ? "—" : money(item.retailRenewalUsd)) + '</td><td>' + (item.retailTransferUsd == null ? "—" : money(item.retailTransferUsd)) + '</td></tr>').join("") +
        '</tbody></table></div><p class="vf-domain-muted">Showing ' + data.count + ' extensions. Prices refreshed ' + new Date(data.updatedAt).toLocaleString() + '.</p>';
    } catch (error) {
      catalogue.textContent = error.message || "Live domain prices are temporarily unavailable. Please try again later.";
    }
  }
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const domain = input.value.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/$/, "");
    submit.disabled = true;
    status.textContent = "Checking live availability…";
    result.textContent = "Checking live availability…";
    try {
      const response = await fetch("/api/domains/search?domain=" + encodeURIComponent(domain), { cache: "no-store", headers: { Accept: "application/json" } });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error("Domain availability is temporarily unavailable. Please try again shortly.");
      const available = data.available;
      const label = data.status === "available" ? "Available" : data.status === "unavailable" ? "Already registered / unavailable" : data.status === "invalid" ? "Invalid domain name" : "Could not verify availability";
      result.innerHTML = '<div class="vf-domain-result"><strong>' + escapeHtml(data.domain) + '</strong><span class="vf-domain-status">' + label + '</span></div><p class="vf-domain-muted">Confirm the final price and availability at checkout before registering. Search results do not reserve a domain.</p>';
      selectedDomain = data.status === "available" ? data.domain : "";
      selectedCheckoutKey = selectedDomain ? crypto.randomUUID() : "";
      updatePurchaseState();
      status.textContent = data.status === "unknown" ? "We could not confirm availability. Please retry in a moment." : "Search completed.";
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
  loadPrices();
})();

