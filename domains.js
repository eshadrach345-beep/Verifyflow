(() => {
  const form = document.getElementById("vf-domain-search");
  const input = document.getElementById("vf-domain-input");
  const submit = document.getElementById("vf-domain-submit");
  const status = document.getElementById("vf-domain-search-status");
  const result = document.getElementById("vf-domain-result");
  const catalogue = document.getElementById("vf-domain-catalogue");
  const money = value => "$" + Number(value).toFixed(2);
  const escapeHtml = value => String(value).replace(/[&<>"']/g, ch => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  }[ch]));
  async function loadPrices() {
    try {
      const response = await fetch("/api/domains/catalog", { cache: "no-store", headers: { Accept: "application/json" } });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok || !Array.isArray(data.items)) throw new Error(data.error || "Catalogue unavailable");
      catalogue.innerHTML = '<div class="vf-domain-table-wrap"><table class="vf-domain-table"><thead><tr><th>Extension</th><th>Registration / year</th><th>Renewal / year</th><th>Transfer</th></tr></thead><tbody>' +
        data.items.map(item => '<tr><td>' + escapeHtml(item.tld) + '</td><td>' + money(item.retailRegistrationUsd) + '</td><td>' + (item.retailRenewalUsd == null ? "—" : money(item.retailRenewalUsd)) + '</td><td>' + (item.retailTransferUsd == null ? "—" : money(item.retailTransferUsd)) + '</td></tr>').join("") +
        '</tbody></table></div><p class="vf-domain-muted">Showing ' + data.count + ' extensions. Prices refreshed ' + new Date(data.updatedAt).toLocaleString() + '.</p>';
    } catch (error) {
      catalogue.textContent = error.message || "NameSilo's price catalogue is not available yet. Configure NAMESILO_API_KEY in Vercel.";
    }
  }
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const domain = input.value.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/$/, "");
    submit.disabled = true;
    status.textContent = "Checking live availability…";
    result.textContent = "Contacting NameSilo…";
    try {
      const response = await fetch("/api/domains/search?domain=" + encodeURIComponent(domain), { cache: "no-store", headers: { Accept: "application/json" } });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Domain search failed.");
      const available = data.available;
      const label = available === true ? "Available" : available === false ? "Already registered" : "Availability response received";
      result.innerHTML = '<div class="vf-domain-result"><strong>' + escapeHtml(data.domain) + '</strong><span class="vf-domain-status">' + label + '</span></div><p class="vf-domain-muted">Confirm the final price and availability at checkout before registering. Search results do not reserve a domain.</p>';
      status.textContent = "Search completed.";
    } catch (error) {
      result.textContent = error.message || "NameSilo could not check this domain.";
      status.textContent = "Search could not be completed.";
    } finally {
      submit.disabled = false;
    }
  });
  loadPrices();
})();