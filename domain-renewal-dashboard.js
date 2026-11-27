(() => {
  const panel = document.getElementById("vf-dashboard-domain-renew");
  const form = document.getElementById("vf-dashboard-domain-renew-form");
  const domainInput = document.getElementById("vf-dashboard-renew-domain");
  const estimate = document.getElementById("vf-dashboard-renew-estimate");
  const button = document.getElementById("vf-dashboard-renew-submit");
  const status = document.getElementById("vf-dashboard-renew-status");
  if (!panel || !form) return;
  const money = value => "$" + Number(value).toFixed(2);
  let prices = [];
  let orderingEnabled = false;
  async function init() {
    try {
      const auth = await fetch("/api/auth/me", { credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } });
      const user = await auth.json().catch(() => ({}));
      if (!auth.ok || !user.ok || !user.user) return;
      panel.hidden = false;
      const response = await fetch("/api/domains/catalog", { cache: "no-store", headers: { Accept: "application/json" } });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok || !Array.isArray(data.items)) throw new Error("Live renewal prices are temporarily unavailable.");
      prices = data.items;
      orderingEnabled = data.orderingEnabled === true;
      button.disabled = !orderingEnabled;
      if (!orderingEnabled) status.textContent = data.purchaseMessage || "Domain renewals are temporarily paused.";
      updateEstimate();
    } catch (error) {
      panel.hidden = false;
      status.textContent = error.message || "Domain renewal is temporarily unavailable.";
      button.disabled = true;
    }
  }
  function updateEstimate() {
    const domain = String(domainInput.value || "").trim().toLowerCase();
    const row = prices.filter(item => domain.endsWith(String(item.tld || "").toLowerCase()))
      .sort((a, b) => String(b.tld || "").length - String(a.tld || "").length)[0];
    const value = Number(row?.retailRenewalUsd);
    estimate.textContent = Number.isFinite(value) && value > 0
      ? "Estimated one-year renewal price: " + money(value) + " USD before any applicable VAT. The registrar rechecks ownership and the final price before checkout."
      : "No verified renewal price is available for this extension yet.";
  }
  domainInput.addEventListener("input", updateEstimate);
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!orderingEnabled) return;
    button.disabled = true;
    status.textContent = "Verifying domain ownership, registrar status and expiration date…";
    const values = Object.fromEntries(new FormData(form).entries());
    try {
      const response = await fetch("/api/domains/renew", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ domain: values.domain, years: Number(values.years), checkoutKey: crypto.randomUUID() })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) {
        status.textContent = data.error || "The domain renewal could not be completed.";
        if (response.status < 500) button.disabled = false;
        else status.textContent += " Check your account orders before retrying.";
        return;
      }
      status.textContent = (data.message || "Renewal submitted.") + " Order " + data.orderNumber + ".";
      button.disabled = true;
    } catch {
      status.textContent = "We could not confirm the response. Check your VerifyFlow orders before retrying to avoid a duplicate renewal.";
      button.disabled = true;
    }
  });
  init();
})();
