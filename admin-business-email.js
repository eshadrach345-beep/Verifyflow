"use strict";
(() => {
  const status = document.getElementById("business-email-queue-status");
  const container = document.getElementById("business-email-queue-items");
  if (!status || !container) return;

  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));

  let orders = [];

  function render() {
    if (!orders.length) {
      container.innerHTML = '<div class="empty">No paid Business Email orders currently need manual attention.</div>';
      return;
    }
    container.innerHTML = orders.map((order, orderIndex) => {
      const mailboxes = (order.mailboxes || []).map((mailbox, mailboxIndex) => {
        const revealKey = orderIndex + ":" + mailboxIndex;
        return '<div class="vf-business-email-mailbox">' +
          '<div><strong>' + escapeHtml(mailbox.emailAddress) + '</strong>' +
          '<small>' + escapeHtml(mailbox.displayName) + ' · ' + escapeHtml(mailbox.status || "pending") + '</small></div>' +
          '<button class="admin-btn" type="button" data-reveal-password="' + escapeHtml(revealKey) + '">Show initial password</button>' +
          '<code data-mailbox-secret="' + escapeHtml(revealKey) + '" hidden></code>' +
          '</div>';
      }).join("");

      const failure = order.lastErrorMessage
        ? '<div class="vf-business-email-error"><strong>' + escapeHtml(order.lastErrorCode || "Needs attention") +
          '</strong><br>' + escapeHtml(order.lastErrorMessage) + '</div>' : "";
      const dnsRows = (order.dnsRecords || []).map(record =>
        '<div class="vf-business-email-dns-row"><strong>' + escapeHtml(record.host) + '</strong><span>' +
        escapeHtml(record.type) + (record.priority ? ' · priority ' + Number(record.priority) : '') +
        '</span><code>' + escapeHtml(record.value) + '</code></div>'
      ).join("");
      const automaticInFlight = order.fulfilmentStatus === "submitting" ||
        ["provisioning", "dns_pending"].includes(order.status);
      return '<article class="vf-business-email-card">' +
        '<div class="vf-business-email-card-head"><strong>' + escapeHtml(order.domain) + ' · ' +
          escapeHtml(order.orderNumber) + '</strong><span class="status">' + escapeHtml(order.status || "pending") + '</span></div>' +
        '<div class="vf-business-email-meta">Customer: ' + escapeHtml(order.customerEmail) +
          ' · ' + Number(order.quantity || 0) + ' mailbox(es) · $' +
          (Number(order.amountMinor || 0) / 100).toFixed(2) + ' USD<br>' +
          'Automatic fulfilment: ' + escapeHtml(order.fulfilmentStatus || "not started") +
          ' · Domain: ' + escapeHtml(order.domainStatus || "pending") +
          ' · Mailbox seats: ' + escapeHtml(order.seatsStatus || "pending") +
          ' · DNS: ' + escapeHtml(order.dnsStatus || "pending") + '</div>' +
        failure +
        '<div class="vf-business-email-dns"><strong>DNS records to verify or add at NameSilo</strong>' +
        (dnsRows || '<small>Openprovider has not returned DKIM records yet. Refresh this queue after the supplier response is available.</small>') +
        '</div>' +
        '<div class="vf-business-email-mailboxes">' + mailboxes + '</div>' +
        '<div class="vf-business-email-actions"><button class="admin-btn" type="button" data-complete-business-email="' + escapeHtml(order.orderId) + '"' +
        (automaticInFlight ? ' disabled' : '') + '>Mark manually fulfilled</button>' +
        '<small>' + (automaticInFlight
          ? 'Automatic Openprovider setup is still in progress. Manual completion is locked until that attempt stops.'
          : 'Only mark complete after every mailbox works and the domain mail DNS has been tested.') + '</small></div>' +
        '</article>';
    }).join("");
  }

  async function loadQueue() {
    status.textContent = "Loading paid Business Email orders…";
    try {
      const response = await fetch("/api/admin/business-email-queue", {
        credentials: "same-origin",
        cache: "no-store",
        headers: { Accept: "application/json" }
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Business Email queue could not be loaded.");
      orders = Array.isArray(data.orders) ? data.orders : [];
      render();
      status.textContent = !data.dnsAutomationConfigured
        ? "Automatic Openprovider setup is enabled. NameSilo DNS API is not configured; manual DNS records are shown on orders that need fallback."
        : orders.length
          ? orders.length + " paid Business Email order(s) need manual attention or reconciliation."
          : "No Business Email fallback orders need attention.";
    } catch (error) {
      orders = [];
      container.innerHTML = '<div class="empty">' + escapeHtml(error.message || "Business Email queue unavailable.") + '</div>';
      status.textContent = "The protected Business Email fallback queue could not be loaded.";
    }
  }

  container.addEventListener("click", async event => {
    const completeButton = event.target instanceof Element ? event.target.closest("[data-complete-business-email]") : null;
    if (completeButton) {
      if (completeButton.disabled) return;
      const orderId = String(completeButton.dataset.completeBusinessEmail || "");
      if (!orderId || !window.confirm("Confirm that every mailbox has been created, the domain mail DNS has been configured, and sending/receiving has been tested. Mark this paid order complete?")) return;
      completeButton.disabled = true;
      try {
        const response = await fetch("/api/admin/fulfilment", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ orderId, action: "complete_business_email_manual", confirmed: true })
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.ok) throw new Error(data.error || "The Business Email order could not be marked complete.");
        await loadQueue();
      } catch (error) {
        status.textContent = error.message || "Manual fulfilment confirmation failed.";
        completeButton.disabled = false;
      }
      return;
    }
    const button = event.target instanceof Element ? event.target.closest("[data-reveal-password]") : null;
    if (!button) return;
    const [orderIndex, mailboxIndex] = String(button.dataset.revealPassword || "").split(":").map(Number);
    const mailbox = orders[orderIndex]?.mailboxes?.[mailboxIndex];
    const key = orderIndex + ":" + mailboxIndex;
    const output = [...container.querySelectorAll("[data-mailbox-secret]")]
      .find(element => element.dataset.mailboxSecret === key);
    if (!mailbox || !output) return;
    if (!output.hidden) {
      output.textContent = "";
      output.hidden = true;
      button.textContent = "Show initial password";
      return;
    }
    output.textContent = String(mailbox.initialPassword || "");
    output.hidden = false;
    button.textContent = "Hide initial password";
  });

  document.getElementById("refresh")?.addEventListener("click", loadQueue);
  document.getElementById("refresh")?.addEventListener("click", loadQueue);
  loadQueue();
})();