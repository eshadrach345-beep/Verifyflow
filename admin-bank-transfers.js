"use strict";
// Admin: direct bank transfers into VerifyFlow's own account. Confirm only after the money shows in the bank app.
(() => {
  const root = document.getElementById("bank-transfers-body");
  const refresh = document.getElementById("bank-transfers-refresh");
  if (!root) return;
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const naira = k => "₦" + (Number(k) / 100).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const usd = c => "$" + (Number(c) / 100).toFixed(2);
  const label = t => t.status === "paid" ? "Credited" : t.status === "failed" ? "Not received" : t.customerMarkedSent ? "Customer says sent" : "Waiting for customer";
  async function load() {
    root.innerHTML = '<tr><td colspan="6" class="empty">Loading…</td></tr>';
    try {
      const r = await fetch("/api/admin/bank-transfers", { credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) throw new Error(d.error || "Unavailable.");
      const waiting = d.transfers.filter(t => t.status === "pending" && t.customerMarkedSent).length;
      const badge = document.getElementById("bank-transfers-waiting");
      if (badge) badge.textContent = waiting ? waiting + " to check" : "None waiting";
      root.innerHTML = d.transfers.length ? d.transfers.map(t =>
        '<tr><td><b>' + esc(t.code) + '</b><br><span class="muted">' + esc(new Date(t.createdAt).toLocaleString()) + '</span></td>' +
        '<td>' + esc(t.name || "") + '<br><span class="muted">' + esc(t.email) + '</span></td>' +
        '<td><b>' + esc(naira(t.amountKobo)) + '</b><br><span class="muted">wallet ' + esc(usd(t.walletAmountMinor)) + '</span></td>' +
        '<td><span class="status ' + esc(t.status) + '">' + esc(label(t)) + '</span></td>' +
        '<td>' + (t.status === "pending"
          ? '<button type="button" data-act="confirm" data-ref="' + esc(t.paymentReference) + '" data-amount="' + esc(naira(t.amountKobo)) + '" data-code="' + esc(t.code) + '">Money received: credit wallet</button> ' +
            '<button type="button" data-act="reject" data-ref="' + esc(t.paymentReference) + '" data-code="' + esc(t.code) + '">Not received</button>'
          : '—') + '</td></tr>').join("")
        : '<tr><td colspan="6" class="empty">No bank transfers yet.</td></tr>';
    } catch (e) {
      root.innerHTML = '<tr><td colspan="6" class="empty">' + esc(e.message) + '</td></tr>';
    }
  }
  root.addEventListener("click", async e => {
    const b = e.target.closest("button[data-act]");
    if (!b) return;
    const act = b.dataset.act;
    const ok = act === "confirm"
      ? confirm("Did " + b.dataset.amount + " (code " + b.dataset.code + ") arrive in your Moniepoint account? The customer's wallet will be credited.")
      : confirm("Mark " + b.dataset.code + " as NOT received? The customer will not be credited.");
    if (!ok) return;
    b.disabled = true;
    try {
      const r = await fetch("/api/admin/bank-transfers", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ ref: b.dataset.ref, action: act }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) throw new Error(d.error || "Could not save.");
    } catch (err) { alert(err.message); }
    load();
  });
  refresh?.addEventListener("click", load);
  load();
  setInterval(load, 60000);
})();
