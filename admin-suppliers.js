"use strict";
(() => {
  const host = document.getElementById("supplier-connections-content");
  if (!host) return;
  const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));
  const walletLabel = provider => {
    if (provider.balance == null) return "—";
    const amount = Number(provider.balance);
    if (!Number.isFinite(amount)) return "—";
    return amount.toLocaleString("en-US", { maximumFractionDigits: 6 }) +
      (provider.currency ? " " + provider.currency : " (currency not returned)");
  };
  function minimumDepositControl(provider, amountMinor) {
    const amount = amountMinor == null ? "" : (Number(amountMinor) / 100).toFixed(2);
    return '<div class="supplier-minimum-setting"><label>Minimum deposit (USD)<input type="number" min="0" max="1000000" step="0.01" data-minimum-deposit="' + esc(provider) + '" value="' + esc(amount) + '" placeholder="Enter supplier minimum"></label><button class="admin-btn" type="button" data-save-minimum="' + esc(provider) + '">Save minimum</button><small>Enter the supplier’s minimum for one deposit. Use 0 if there is no minimum.</small></div>';
  }
  async function load() {
    host.innerHTML = '<div class="empty">Checking supplier connections…</div>';
    try {
      const response = await fetch("/api/admin/suppliers", {
        credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" }
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Supplier report unavailable.");
      host.innerHTML = data.providers.map(provider => {
        const status = provider.connected ? "Connected" : "Not connected";
        const services = Number(provider.eligibleCount || 0);
        const checked = data.updatedAt ? new Date(data.updatedAt).toLocaleString() : "Not checked";
        return '<article class="admin-card supplier-card"><div class="supplier-card-head"><strong>' + esc(provider.label) + '</strong><span class="status ' + (provider.connected ? 'completed' : 'failed') + '">' + esc(status) + '</span></div>' +
          '<div class="supplier-balance-label">Available supplier balance</div><div class="big">' + esc(walletLabel(provider)) + '</div>' +
          (provider.reserved == null ? '' : '<small>Reserved funds: <b>' + esc(Number(provider.reserved).toLocaleString("en-US", { maximumFractionDigits: 6 })) + ' ' + esc(provider.currency || '') + '</b></small>') +
          '<small>' + esc(provider.catalogueLabel || "Catalogue entries") + ': <b>' + esc(provider.totalServices ?? services) + '</b></small>' +
          '<small>' + esc(provider.message || "") + '</small><small>Last checked: ' + esc(checked) + '</small>' +
          (provider.supportsFundingSettings ? minimumDepositControl(provider.provider, data.minimumDeposits?.[provider.provider]) : "") +
          '</article>';
      }).join("");
      const cloudzy = data.cloudzy || {};
      host.insertAdjacentHTML("beforeend", '<article class="admin-card supplier-card"><div class="supplier-card-head"><strong>Cloudzy · Windows RDP</strong><span class="status ' + (cloudzy.configured ? 'completed' : 'failed') + '">' + (cloudzy.configured ? 'Token configured' : 'Not configured') + '</span></div><div class="supplier-balance-label">Supplier wallet balance</div><div class="big">Not verified</div><small>' + esc(cloudzy.message || "Balance endpoint not verified.") + '</small><small>RDP catalogue and provisioning checks are shown separately in Launch Readiness.</small></article>');
      host.insertAdjacentHTML("beforeend", '<p class="admin-foot">Balances are fetched from supplier APIs when this panel loads. A missing balance is never treated as zero. Minimum deposit guidance is available only for approved funding suppliers; saving it does not transfer money or place an order. Cloudzy is shown separately because its balance endpoint is not verified.</p>');
      if (!host.dataset.minimumDepositHandler) { host.dataset.minimumDepositHandler = "true"; host.addEventListener("click", async event => {
        const button = event.target.closest("[data-save-minimum]");
        if (!button) return;
        const provider = button.dataset.saveMinimum;
        const field = host.querySelector('[data-minimum-deposit="' + provider + '"]');
        const value = Number(field?.value || 0);
        if (!Number.isFinite(value) || value < 0) return;
        button.disabled = true; button.textContent = "Saving…";
        try {
          const response = await fetch("/api/admin/suppliers", {
            method: "POST", credentials: "same-origin",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({ provider, minimumDeposit: value })
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok || !result.ok) throw new Error(result.error || "Could not save supplier minimum.");
          await load();
        } catch (error) {
          button.disabled = false; button.textContent = "Save minimum";
          const note = button.parentElement.querySelector("small");
          if (note) note.textContent = error.message || "Could not save supplier minimum.";
        }
      }); }
    } catch (error) {
      host.innerHTML = '<div class="empty">' + esc(error.message || "Supplier report unavailable.") + '</div>';
    }
  }
  document.getElementById("refresh")?.addEventListener("click", load);
  load();
})();
