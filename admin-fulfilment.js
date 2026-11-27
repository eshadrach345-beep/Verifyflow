"use strict";
(() => {
  const body = document.getElementById("fulfilment-queue-body");
  if (!body) return;
  const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));
  const money = (minor, currency) => {
    try {
      return new Intl.NumberFormat("en-US", { style: "currency", currency: currency || "USD" })
        .format(Number(minor || 0) / 100);
    } catch {
      return (currency || "USD") + " " + (Number(minor || 0) / 100).toFixed(2);
    }
  };
  const supplierBalanceMinor = snapshot => {
    if (!snapshot) return null;
    if (snapshot.balanceCents != null && Number.isSafeInteger(Number(snapshot.balanceCents))) return Number(snapshot.balanceCents);
    if (snapshot.balance == null || !Number.isFinite(Number(snapshot.balance))) return null;
    return Math.round(Number(snapshot.balance) * 100);
  };
  async function loadQueue() {
    body.innerHTML = '<tr><td colspan="8" class="empty">Loading fulfilment queue…</td></tr>';
    try {
      const response = await fetch("/api/admin/fulfilment", {
        credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" }
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Queue unavailable.");
      const jobs = Array.isArray(data.jobs) ? data.jobs : [];
      let supplierSnapshot = null;
      try {
        const supplierResponse = await fetch("/api/admin/suppliers", {
          credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" }
        });
        const supplierData = await supplierResponse.json().catch(() => ({}));
        if (supplierResponse.ok && supplierData.ok) supplierSnapshot = supplierData;
      } catch {}
      const balances = {};
      if (supplierSnapshot) {
        balances.voidmob = supplierBalanceMinor(supplierSnapshot.voidMob);
        balances.herosms = supplierSnapshot.heroSms?.balance == null ? null : Math.round(Number(supplierSnapshot.heroSms.balance) * 100);
        for (const provider of supplierSnapshot.providers || []) balances[provider.provider] = provider.balance == null ? null : Math.round(Number(provider.balance) * 100);
      }
      const pendingCosts = {};
      for (const job of jobs) {
        if (job.fulfilment_status !== "pending" || job.supplier_cost_minor == null) continue;
        const currency = String(job.supplier_currency || "USD").toUpperCase();
        if (currency !== "USD") continue;
        pendingCosts[job.supplier] = (pendingCosts[job.supplier] || 0) + Number(job.supplier_cost_minor);
      }
      const fundingGuidance = supplier => {
        if (!supplierSnapshot) return "Supplier balance unavailable";
        const balance = balances[supplier];
        if (balance == null) return "Balance unavailable — check supplier dashboard";
        const shortfall = Math.max(0, (pendingCosts[supplier] || 0) - balance);
        if (!shortfall) return "No top-up indicated by current balance";
        const minimum = supplierSnapshot.minimumDeposits?.[supplier];
        if (minimum == null) return "Set minimum deposit in Supplier Catalogues";
        const deposit = Math.max(shortfall, Number(minimum));
        return "Deposit at least " + money(deposit, "USD") + " (shortfall " + money(shortfall, "USD") + ")";
      };
      if (!jobs.length) {
        body.innerHTML = '<tr><td colspan="8" class="empty">No supplier jobs have been created yet.</td></tr>';
        return;
      }
      body.innerHTML = jobs.map(job => {
        const manualOrder = job.supplier === "manual" && job.product_type === "manual_service";
        const action = manualOrder && ["paid", "processing"].includes(job.order_status) && job.fulfilment_status === "pending" ? "complete_manual" :
          !manualOrder && ["paid", "processing"].includes(job.order_status) && job.fulfilment_status === "pending" ? "submit" :
          !manualOrder && ["paid", "processing"].includes(job.order_status) && job.fulfilment_status === "unknown" && job.order_status === "processing" && job.supplier === "justanotherpanel" && job.product_type === "smm_service" ? "complete_smm_manually" :
          !manualOrder && ["paid", "processing"].includes(job.order_status) && job.fulfilment_status === "unknown" && job.supplier === "voidmob" ? "retry_unknown" : null;
        const fundingIssue = /insufficient|balance|funds|deposit/i.test(String(job.last_error_code || "") + " " + String(job.last_error_message || ""));
        const actionLabel = action === "complete_manual" ? "Complete manually" : action === "complete_smm_manually" ? "Manual SMM fallback" : action === "retry_unknown" ? "Reconcile safely" : fundingIssue ? "Retry after funding" : "Submit";
        const costBasisMinor = job.supplier_cost_minor != null
          ? Number(job.supplier_cost_minor)
          : job.quoted_supplier_cost_minor == null ? null : Number(job.quoted_supplier_cost_minor);
        const costLabel = job.supplier_cost_minor != null
          ? money(job.supplier_cost_minor, job.supplier_currency) + (job.supplier === "manual" ? " · actual" : " · recorded")
          : job.quoted_supplier_cost_minor != null
            ? money(job.quoted_supplier_cost_minor, "USD") + " · reference"
            : "—";
        const retailMinor = job.retail_price_minor == null ? null : Number(job.retail_price_minor);
        const markupPercent = costBasisMinor != null && costBasisMinor > 0 && Number.isFinite(retailMinor)
          ? ((retailMinor - costBasisMinor) / costBasisMinor * 100) : null;
        const actualCostRecorded = job.supplier_cost_minor != null;
        const grossProfit = costBasisMinor == null || !Number.isFinite(retailMinor)
          ? "" : (actualCostRecorded ? " · gross " : " · projected gross ") + money(retailMinor - costBasisMinor, "USD");
        const markupLabel = actualCostRecorded ? "actual markup" : "reference markup";
        const retailLabel = retailMinor == null ? "" : " · retail " + money(retailMinor, "USD") +
          grossProfit + (markupPercent == null ? "" : " · " + markupPercent.toFixed(1) + "% " + markupLabel);
        return '<tr><td><b>' + esc(job.order_number) + '</b></td>' +
          '<td>' + esc(job.product_name) + '<br><span class="muted">' + esc(job.product_type) + ' · ' + esc(job.supplier === "manual" ? "VerifyFlow manual" : job.supplier || "supplier") + '</span>' + (job.service_details ? '<br><small class="muted">Customer setup: ' + esc(job.service_details) + '</small>' : '') + '</td>' +
          '<td><span class="status ' + esc(job.fulfilment_status) + '">' + esc(job.fulfilment_status) + '</span></td>' +
          '<td>' + esc(job.supplier_status || "—") + '</td>' +
          '<td>' + esc(costLabel) + '<small class="muted">' + esc(retailLabel) + '</small></td>' +
          '<td>' + esc(job.fulfilment_status === "pending" && job.supplier !== "manual" ? fundingGuidance(job.supplier) : "—") + '</td>' +
          '<td>' + esc(job.last_error_message || job.last_error_code || "—") + '</td>' +
          '<td>' + (action ? '<button class="admin-btn" type="button" data-submit-order="' + esc(job.order_id) + '" data-submit-action="' + esc(action) + '">' + esc(actionLabel) + '</button>' : "—") + '</td></tr>';
      }).join("");
    } catch (error) {
      body.innerHTML = '<tr><td colspan="8" class="empty">' + esc(error.message || "Queue unavailable.") + '</td></tr>';
    }
  }
  body.addEventListener("click", async event => {
    const button = event.target.closest("[data-submit-order]");
    if (!button) return;
    let deliveryNote = "";
    let actualCostMinor = null;
    let confirmSupplierNotCreated = false;
    const action = button.dataset.submitAction || "submit";
    const isManualCompletion = action === "complete_manual" || action === "complete_smm_manually";
    if (action === "complete_smm_manually") {
      const confirmation = window.prompt("Open the JustAnotherPanel order history and search for this order first. Type NO ORDER FOUND only when you have confirmed that JAP did not create an order. Do not continue if the result is uncertain:");
      if (confirmation === null) return;
      if (confirmation.trim() !== "NO ORDER FOUND") {
        document.getElementById("message").textContent = "Manual fallback cancelled. Check the supplier order history first; an uncertain supplier result must not be purchased again.";
        return;
      }
      confirmSupplierNotCreated = true;
    }
    if (isManualCompletion) {
      const deliveryPrompt = action === "complete_smm_manually"
        ? "Enter the manual SMM delivery details that should appear in the customer's order:"
        : "Enter the VPS, RDP, hosting or SSL delivery details that should appear in the customer's order:";
      deliveryNote = window.prompt(deliveryPrompt);
      if (deliveryNote === null) return;
      deliveryNote = deliveryNote.trim();
      if (deliveryNote.length < 4) {
        document.getElementById("message").textContent = "Enter at least four characters of delivery details before completing this order.";
        return;
      }
      const actualCost = window.prompt("Actual amount paid to fulfil this order in USD (e.g. 24.00). Leave blank to keep the reference cost for profit reporting:");
      if (actualCost === null) return;
      if (actualCost.trim() !== "") {
        if (!/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(actualCost.trim())) {
          document.getElementById("message").textContent = "Enter the actual cost as a USD amount with up to two decimal places, or leave it blank.";
          return;
        }
        actualCostMinor = Math.round(Number(actualCost.trim()) * 100);
        if (!Number.isSafeInteger(actualCostMinor)) {
          document.getElementById("message").textContent = "The actual fulfilment cost is too large.";
          return;
        }
      }
    }
    button.disabled = true;
    button.textContent = isManualCompletion ? "Saving delivery…" : "Submitting…";
    try {
      const response = await fetch("/api/admin/fulfilment", {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ orderId: button.dataset.submitOrder, action, ...(deliveryNote ? { deliveryNote } : {}), ...(actualCostMinor != null ? { actualCostMinor } : {}), ...(confirmSupplierNotCreated ? { confirmSupplierNotCreated: true } : {}) })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "The supplier request could not be submitted.");
      await loadQueue();
      document.getElementById("message").textContent = "Fulfilment queue updated. Current result: " + (data.result?.status || "processed") + ".";
      document.getElementById("refresh")?.click();
    } catch (error) {
      document.getElementById("message").textContent = error.message || "The supplier request could not be submitted.";
      button.disabled = false;
      button.textContent = button.dataset.submitAction === "complete_manual" ? "Complete manually" : button.dataset.submitAction === "complete_smm_manually" ? "Manual SMM fallback" : "Submit";
    }
  });
  document.getElementById("refresh")?.addEventListener("click", loadQueue);
  loadQueue();
})();
