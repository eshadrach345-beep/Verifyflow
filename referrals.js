// VerifyFlow "Refer & earn" page.
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var money = function (cents) { return "$" + (Number(cents || 0) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var date = function (value) { try { return new Date(value).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }); } catch (e) { return ""; } };
  var statusLabel = { pending: "Clearing", approved: "Earned", void: "Cancelled", requested: "Processing", paid: "Paid", rejected: "Declined" };
  var state = null;

  function setMsg(text, tone) {
    var el = $("rf-payout-msg");
    el.textContent = text;
    el.className = "rf-msg" + (tone ? " " + tone : "");
  }

  function share(link) {
    var text = "I use VerifyFlow for virtual numbers, OTP, social media boosting, domains and websites. Join with my link:";
    var enc = encodeURIComponent, u = enc(link), t = enc(text);
    var items = [
      ["WhatsApp", "https://wa.me/?text=" + t + "%20" + u],
      ["Telegram", "https://t.me/share/url?url=" + u + "&text=" + t],
      ["X", "https://twitter.com/intent/tweet?text=" + t + "&url=" + u],
      ["Facebook", "https://www.facebook.com/sharer/sharer.php?u=" + u],
      ["Email", "mailto:?subject=" + enc("Try VerifyFlow") + "&body=" + t + "%20" + u]
    ];
    $("rf-share").innerHTML = items.map(function (i) { return '<a href="' + esc(i[1]) + '" target="_blank" rel="noopener" data-track="Share referral via ' + esc(i[0]) + '">' + esc(i[0]) + "</a>"; }).join("");
  }

  function render(d) {
    state = d;
    $("rf-link").value = d.link;
    $("rf-code").textContent = d.code;
    share(d.link);
    var pct = d.commissionPercent + "%";
    ["rf-percent", "rf-percent-2"].forEach(function (id) { $(id).textContent = pct; });
    document.querySelectorAll(".rf-percent-text").forEach(function (n) { n.textContent = pct; });
    $("rf-hold").textContent = d.holdDays;
    document.querySelectorAll(".rf-hold-text").forEach(function (n) { n.textContent = d.holdDays; });
    $("rf-visits").textContent = d.stats.visits.toLocaleString();
    $("rf-visitors").textContent = d.stats.visitors.toLocaleString() + " unique visitor" + (d.stats.visitors === 1 ? "" : "s");
    $("rf-signups").textContent = d.stats.signups.toLocaleString();
    $("rf-orders").textContent = d.stats.orders.toLocaleString();
    $("rf-sales").textContent = money(d.stats.salesCents) + " in orders";
    $("rf-total").textContent = money(d.balance.earnedCents + d.balance.pendingCents);
    $("rf-pending").textContent = money(d.balance.pendingCents) + " clearing · " + money(d.balance.paidCents) + " paid";
    $("rf-available").textContent = money(d.balance.availableCents);

    $("rf-commissions").innerHTML = d.commissions.length ? d.commissions.map(function (c) {
      return "<tr><td>" + esc(date(c.createdAt)) + "</td><td>" + esc(c.product) + "</td><td>" + esc(c.customer) + '</td><td class="num">' + esc(money(c.orderValueCents)) +
        '</td><td class="num"><b>' + esc(money(c.commissionCents)) + '</b></td><td><span class="rf-pill ' + esc(c.status) + '">' + esc(statusLabel[c.status] || c.status) + "</span></td></tr>";
    }).join("") : '<tr><td colspan="6" class="rf-empty">No referred orders yet. Share your link to start earning.</td></tr>';

    $("rf-payouts").innerHTML = d.payouts.length ? d.payouts.map(function (p) {
      return "<tr><td>" + esc(date(p.createdAt)) + '</td><td class="num">' + esc(money(p.amountCents)) + "</td><td>" + esc(p.method === "bank" ? "Bank" : "USDT") +
        '</td><td><span class="rf-pill ' + esc(p.status) + '">' + esc(statusLabel[p.status] || p.status) + "</span>" + (p.note ? '<br><small style="color:#5d6b76">' + esc(p.note) + "</small>" : "") + "</td></tr>";
    }).join("") : '<tr><td colspan="4" class="rf-empty">No payouts yet.</td></tr>';

    var canRequest = d.balance.availableCents >= d.minPayoutCents && d.balance.requestedCents === 0;
    $("rf-request").disabled = !canRequest;
    if (d.balance.requestedCents > 0) setMsg("Your payout of " + money(d.balance.requestedCents) + " is being processed.", "good");
    else if (!canRequest) setMsg("Minimum payout is " + money(d.minPayoutCents) + ". Keep sharing your link!", "");
    else setMsg("You can withdraw " + money(d.balance.availableCents) + " now.", "good");
  }

  function load() {
    fetch("/api/referrals", { credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { r: r, d: d }; }); })
      .then(function (x) {
        if (x.r.status === 401) { $("rf-app").hidden = true; $("rf-signin").hidden = false; $("rf-link").value = "Sign in to see your link"; return; }
        if (!x.r.ok || !x.d.ok) throw new Error(x.d.error || "Your referral details could not be loaded.");
        render(x.d);
      })
      .catch(function (e) { setMsg(e.message, "bad"); $("rf-commissions").innerHTML = '<tr><td colspan="6" class="rf-empty">' + esc(e.message) + "</td></tr>"; });
  }

  $("rf-copy").addEventListener("click", function () {
    var input = $("rf-link");
    var done = function () { $("rf-copy").textContent = "Copied ✓"; setTimeout(function () { $("rf-copy").textContent = "Copy"; }, 1800); };
    if (navigator.clipboard) navigator.clipboard.writeText(input.value).then(done, function () { input.select(); document.execCommand("copy"); done(); });
    else { input.select(); document.execCommand("copy"); done(); }
  });

  $("rf-method").addEventListener("change", function () {
    var usdt = this.value === "usdt";
    $("rf-usdt-fields").hidden = !usdt;
    $("rf-bank-fields").hidden = usdt;
  });

  $("rf-payout-form").addEventListener("submit", function (event) {
    event.preventDefault();
    if (!state) return;
    var method = $("rf-method").value;
    var details = method === "bank"
      ? { bankName: $("rf-bank").value, accountNumber: $("rf-account").value, accountName: $("rf-account-name").value }
      : { network: $("rf-network").value, address: $("rf-address").value };
    var button = $("rf-request");
    button.disabled = true;
    button.textContent = "Sending request…";
    fetch("/api/referrals", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ action: "payout", method: method, details: details }) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { r: r, d: d }; }); })
      .then(function (x) {
        if (!x.r.ok || !x.d.ok) throw new Error(x.d.error || "Your payout request could not be sent.");
        setMsg("Payout request for " + money(x.d.amountCents) + " sent. We pay within 3 business days.", "good");
        load();
      })
      .catch(function (e) { setMsg(e.message, "bad"); button.disabled = false; })
      .then(function () { button.textContent = "Request payout"; });
  });

  load();
})();
