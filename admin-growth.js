// VerifyFlow Administration: section navigation, traffic analytics and the referral program.
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var fmt = function (n) { return Number(n || 0).toLocaleString("en-US"); };
  var money = function (cents) { return "$" + (Number(cents || 0) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var when = function (v) { try { return new Date(v).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); } catch (e) { return ""; } };
  var day = function (v) { try { return new Date(v).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }); } catch (e) { return ""; } };
  var flag = function (cc) { cc = String(cc || "").toUpperCase(); return /^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(127397 + cc.charCodeAt(0), 127397 + cc.charCodeAt(1)) : "🌐"; };
  var countryName = function (cc) { try { return new Intl.DisplayNames(["en"], { type: "region" }).of(String(cc).toUpperCase()) || cc; } catch (e) { return cc; } };
  var getJson = function (url, options) {
    return fetch(url, Object.assign({ credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } }, options || {}))
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok && d.ok, status: r.status, data: d }; }); });
  };

  /* ---------------- Views ---------------- */
  var VIEWS = {
    overview: ["Overview", "Orders, payments, growth and operations at a glance."],
    analytics: ["Traffic analytics", "Where your visitors come from, what they read and what they click."],
    referrals: ["Referral program", "Referrers, commissions and cash payout requests."],
    orders: ["Customer orders", "Recent orders with payment, supplier cost and gross profit."],
    payments: ["Payments", "Wallet deposits, checkouts and payment-gateway events."],
    products: ["Social media products", "Publish and price JustAnotherPanel services for the storefront."],
    suppliers: ["Suppliers", "Supplier connections, balances and funding minimums."],
    fulfilment: ["Fulfilment queue", "Paid orders awaiting supplier submission or reconciliation."],
    email: ["Business email", "Automatic mailbox setup and the manual fulfilment queue."],
    support: ["Support inbox", "Customer conversations that asked for a person."],
    alerts: ["Telegram alerts", "Check delivery of admin notifications."],
    webcall: ["WebCall", "The internal administrator browser phone."],
    readiness: ["Launch readiness", "Configuration, migrations and owner confirmations."]
  };
  var loaded = {};

  function viewFromHash() {
    var hash = decodeURIComponent(location.hash.replace(/^#/, ""));
    if (VIEWS[hash]) return hash;
    var target = hash && document.getElementById(hash);
    var holder = target && target.closest ? target.closest("[data-view]") : null;
    return holder ? holder.getAttribute("data-view") : "overview";
  }

  function show(view) {
    document.querySelectorAll("[data-view]").forEach(function (el) { el.hidden = el.getAttribute("data-view") !== view; });
    document.querySelectorAll("[data-nav]").forEach(function (a) { a.classList.toggle("is-active", a.getAttribute("data-nav") === view); });
    var meta = VIEWS[view] || VIEWS.overview;
    $("vfa-title").textContent = meta[0];
    $("vfa-subtitle").textContent = meta[1];
    document.title = meta[0] + " · VerifyFlow Administration";
    var message = $("message");
    if (message) message.hidden = ["overview", "orders", "payments"].indexOf(view) === -1;
    if (view === "readiness") { var d = document.querySelector("#launch-readiness details"); if (d) d.open = true; }
    if (view === "analytics" && !loaded.analytics) loadAnalytics();
    if (view === "referrals" && !loaded.referrals) loadReferrals();
    var target = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (target && !VIEWS[location.hash.slice(1)]) target.scrollIntoView({ block: "start" }); else window.scrollTo(0, 0);
  }

  window.addEventListener("hashchange", function () { show(viewFromHash()); });
  $("vfa-date").textContent = new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  /* ---------------- Helpers ---------------- */
  function bars(rows, label, value, opts) {
    opts = opts || {};
    if (!rows || !rows.length) return '<div class="empty">No data for this period.</div>';
    var max = Math.max.apply(null, rows.map(function (r) { return Number(value(r)) || 0; })) || 1;
    return '<ul class="vfa-bars">' + rows.slice(0, opts.limit || 12).map(function (r) {
      var v = Number(value(r)) || 0;
      return '<li><span class="lbl" title="' + esc(String(label(r)).replace(/<[^>]+>/g, "")) + '">' + label(r) + '</span><span class="val">' + (opts.format ? opts.format(v, r) : fmt(v)) +
        '</span><span class="bar"><i style="width:' + Math.max(2, Math.round(v / max * 100)) + '%"></i></span></li>';
    }).join("") + "</ul>";
  }

  function delta(now, before) {
    if (!before) return now ? '<small class="up">New this period</small>' : "<small>—</small>";
    var change = Math.round((now - before) / before * 100);
    return '<small class="' + (change >= 0 ? "up" : "down") + '">' + (change >= 0 ? "▲ " : "▼ ") + Math.abs(change) + "% vs previous period</small>";
  }

  function chart(daily) {
    if (!daily.length) return '<div class="empty">No visits recorded yet. Data appears as soon as people browse the site.</div>';
    var W = 1000, H = 230, P = { l: 44, r: 14, t: 14, b: 30 };
    var maxV = Math.max(4, Math.max.apply(null, daily.map(function (d) { return Math.max(d.visitors, d.pageviews); })));
    var step = (W - P.l - P.r) / Math.max(1, daily.length - 1);
    var x = function (i) { return P.l + (daily.length === 1 ? (W - P.l - P.r) / 2 : i * step); };
    var y = function (v) { return P.t + (H - P.t - P.b) * (1 - v / maxV); };
    var line = function (key) { return daily.map(function (d, i) { return (i ? "L" : "M") + x(i).toFixed(1) + " " + y(d[key]).toFixed(1); }).join(" "); };
    var area = line("visitors") + " L" + x(daily.length - 1).toFixed(1) + " " + y(0) + " L" + x(0).toFixed(1) + " " + y(0) + " Z";
    var grid = "";
    for (var g = 0; g <= 4; g += 1) {
      var gv = Math.round(maxV * g / 4), gy = y(gv);
      grid += '<line x1="' + P.l + '" x2="' + (W - P.r) + '" y1="' + gy + '" y2="' + gy + '" stroke="#e5ddcd" stroke-width="1" ' + (g ? 'stroke-dasharray="3 4"' : "") + '/>' +
        '<text x="' + (P.l - 8) + '" y="' + (gy + 4) + '" text-anchor="end" font-size="11" fill="#8d877a" font-family="Inter,Arial">' + fmt(gv) + "</text>";
    }
    var labelsEvery = Math.max(1, Math.ceil(daily.length / 8));
    var labels = daily.map(function (d, i) {
      var last = i === daily.length - 1;
      if (i % labelsEvery && !last) return "";
      if (last && i % labelsEvery && i % labelsEvery < labelsEvery / 2) return "";
      var dt = new Date(d.day + "T12:00:00");
      return '<text x="' + x(i) + '" y="' + (H - 8) + '" text-anchor="middle" font-size="11" fill="#8d877a" font-family="Inter,Arial">' + esc(dt.toLocaleDateString(undefined, { day: "numeric", month: "short" })) + "</text>";
    }).join("");
    var dots = daily.map(function (d, i) { return '<circle cx="' + x(i) + '" cy="' + y(d.visitors) + '" r="3" fill="#13203a"><title>' + esc(d.day) + ": " + fmt(d.visitors) + " visitors · " + fmt(d.pageviews) + " page views</title></circle>"; }).join("");
    return '<div class="vfa-chart-wrap"><svg class="vfa-chart" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Daily visitors and page views">' +
      '<defs><linearGradient id="vfaArea" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#b08d57" stop-opacity=".28"/><stop offset="1" stop-color="#b08d57" stop-opacity="0"/></linearGradient></defs>' +
      grid + '<path d="' + area + '" fill="url(#vfaArea)"/><path d="' + line("pageviews") + '" fill="none" stroke="#b08d57" stroke-width="2" stroke-dasharray="5 4"/>' +
      '<path d="' + line("visitors") + '" fill="none" stroke="#13203a" stroke-width="2.4"/>' + dots + labels + "</svg>" +
      '<div class="vfa-legend"><span><i style="background:#13203a"></i>Visitors</span><span><i style="background:#b08d57"></i>Page views</span></div></div>';
  }

  function table(head, rows) {
    return '<div class="admin-table-wrap"><table class="vfa-table compact"><thead><tr>' + head.map(function (h) { return "<th" + (h.num ? ' class="num"' : "") + ">" + esc(h.t) + "</th>"; }).join("") +
      "</tr></thead><tbody>" + (rows.length ? rows.join("") : '<tr><td colspan="' + head.length + '" class="empty">No data for this period.</td></tr>') + "</tbody></table></div>";
  }

  var channelChip = function (c) { return '<span class="vfa-chip">' + esc(c) + "</span>"; };

  /* ---------------- Analytics ---------------- */
  var range = 30;
  function loadAnalytics() {
    loaded.analytics = true;
    var root = $("vfa-analytics");
    root.innerHTML = '<div class="empty">Loading traffic analytics…</div>';
    getJson("/api/admin/analytics?days=" + range).then(function (res) {
      if (!res.ok) { root.innerHTML = '<div class="admin-alert readiness-warn">' + esc(res.data.error || "Analytics are unavailable.") + "</div>"; return; }
      renderAnalytics(res.data);
    }).catch(function () { root.innerHTML = '<div class="admin-alert readiness-warn">Analytics could not be loaded.</div>'; });
  }

  function renderAnalytics(d) {
    var t = d.totals;
    $("vfa-live").textContent = fmt(t.liveVisitors) + " on the site now";
    var totalSessions = d.channels.reduce(function (s, r) { return s + r.sessions; }, 0) || 1;
    var social = d.sources.filter(function (r) { return r.channel === "Social media"; });
    var search = d.sources.filter(function (r) { return r.channel === "Search" || r.channel === "AI assistants"; });
    var kindLabel = { internal: "Links within the site", outbound: "Links to other websites", whatsapp: "WhatsApp links", email: "Email links", phone: "Phone links", button: "Buttons", link: "Other links" };

    var html = "";
    html += '<div class="vfa-kpis cols-6">' +
      '<article class="vfa-kpi"><span>Visitors</span><strong>' + fmt(t.visitors) + "</strong>" + delta(t.visitors, t.previous.visitors) + "</article>" +
      '<article class="vfa-kpi"><span>Visits</span><strong>' + fmt(t.sessions) + "</strong>" + delta(t.sessions, t.previous.sessions) + "</article>" +
      '<article class="vfa-kpi"><span>Page views</span><strong>' + fmt(t.pageviews) + "</strong>" + delta(t.pageviews, t.previous.pageviews) + "</article>" +
      '<article class="vfa-kpi"><span>Pages / visit</span><strong>' + esc(t.pagesPerSession) + "</strong><small>Average depth</small></article>" +
      '<article class="vfa-kpi"><span>Bounce rate</span><strong>' + esc(t.bounceRate) + "%</strong><small>Left after one page</small></article>" +
      '<article class="vfa-kpi gold"><span>Clicks</span><strong>' + fmt(t.clicks) + "</strong><small>Links &amp; buttons</small></article></div>";

    html += '<div class="vfa-panel"><h3>Daily traffic <small>Visitors and page views</small></h3>' + chart(d.daily) + "</div>";

    html += '<div class="vfa-divider"></div><div class="vfa-cols">' +
      '<div class="vfa-panel"><h3>Traffic channels <small>Share of visits</small></h3>' +
      bars(d.channels, function (r) { return esc(r.channel) + "<small>" + fmt(r.visitors) + " visitors · " + esc(r.bounceRate) + "% bounce</small>"; }, function (r) { return r.sessions; }, { format: function (v) { return fmt(v) + " · " + Math.round(v / totalSessions * 100) + "%"; } }) + "</div>" +
      '<div class="vfa-panel"><h3>All sources <small>Visits</small></h3>' +
      bars(d.sources, function (r) { return esc(r.source) + "<small>" + esc(r.channel) + "</small>"; }, function (r) { return r.sessions; }, { limit: 14 }) + "</div></div>";

    html += '<div class="vfa-divider"></div><div class="vfa-cols three">' +
      '<div class="vfa-panel"><h3>Social networks <small>Visits</small></h3>' + bars(social, function (r) { return esc(r.source); }, function (r) { return r.sessions; }) + "</div>" +
      '<div class="vfa-panel"><h3>Search &amp; AI <small>Visits</small></h3>' + bars(search, function (r) { return esc(r.source); }, function (r) { return r.sessions; }) + "</div>" +
      '<div class="vfa-panel"><h3>Referring websites <small>Visits</small></h3>' + bars(d.referringSites, function (r) { return esc(r.host); }, function (r) { return r.sessions; }) + "</div></div>";

    html += '<div class="vfa-divider"></div><div class="vfa-panel"><h3>Sources that bring customers <small>First visit → sign-ups &amp; orders</small></h3>' +
      table([{ t: "Channel" }, { t: "Source" }, { t: "Sign-ups", num: 1 }, { t: "Buyers", num: 1 }, { t: "Orders", num: 1 }, { t: "Revenue", num: 1 }],
        d.conversions.map(function (r) { return "<tr><td>" + channelChip(r.channel) + "</td><td>" + esc(r.source) + '</td><td class="num">' + fmt(r.signups) + '</td><td class="num">' + fmt(r.buyers) + '</td><td class="num">' + fmt(r.orders) + '</td><td class="num"><b>' + money(r.revenueCents) + "</b></td></tr>"; })) +
      '<p class="vfa-note">Each customer is credited to the source of their very first visit. Accounts created before tracking began are grouped as “Before tracking”.</p></div>';

    html += '<div class="vfa-divider"></div><div class="vfa-cols">' +
      '<div class="vfa-panel"><h3>Campaigns <small>UTM-tagged links</small></h3>' +
      table([{ t: "Campaign" }, { t: "Source / medium" }, { t: "Visits", num: 1 }],
        d.campaigns.map(function (r) { return "<tr><td><b>" + esc(r.campaign) + "</b></td><td>" + esc(r.source) + " / " + esc(r.medium) + '</td><td class="num">' + fmt(r.sessions) + "</td></tr>"; })) + "</div>" +
      '<div class="vfa-panel"><h3>Referral links <small>Visits from referrers</small></h3>' +
      table([{ t: "Code" }, { t: "Referrer" }, { t: "Visits", num: 1 }, { t: "Sign-ups", num: 1 }],
        d.referralCodes.map(function (r) { return "<tr><td><b>" + esc(r.code) + "</b></td><td>" + esc(r.owner) + '</td><td class="num">' + fmt(r.sessions) + '</td><td class="num">' + fmt(r.signups) + "</td></tr>"; })) + "</div></div>";

    html += '<div class="vfa-divider"></div><div class="vfa-cols">' +
      '<div class="vfa-panel"><h3>Landing pages <small>Where visits begin</small></h3>' + bars(d.landingPages, function (r) { return esc(r.path); }, function (r) { return r.sessions; }) + "</div>" +
      '<div class="vfa-panel"><h3>Most viewed pages <small>Page views</small></h3>' + bars(d.pages, function (r) { return esc(r.path) + (r.title ? "<small>" + esc(r.title) + "</small>" : ""); }, function (r) { return r.pageviews; }) + "</div></div>";

    html += '<div class="vfa-divider"></div><div class="vfa-panel"><h3>What people click <small>Links and buttons</small></h3>' +
      '<div class="vfa-cols"><div>' + bars(d.clickKinds, function (r) { return esc(kindLabel[r.kind] || r.kind); }, function (r) { return r.clicks; }) + "</div><div></div></div>" +
      table([{ t: "Link or button" }, { t: "Goes to" }, { t: "On page" }, { t: "Clicks", num: 1 }, { t: "People", num: 1 }],
        d.clicks.map(function (r) { return "<tr><td><b>" + esc(r.label) + '</b><br><small class="muted">' + esc(kindLabel[r.kind] || r.kind || "") + "</small></td><td>" + esc(r.url || "—") + "</td><td>" + esc(r.path) + '</td><td class="num">' + fmt(r.clicks) + '</td><td class="num">' + fmt(r.visitors) + "</td></tr>"; })) + "</div>";

    html += '<div class="vfa-divider"></div><div class="vfa-cols three">' +
      '<div class="vfa-panel"><h3>Countries <small>Visitors</small></h3>' + bars(d.countries, function (r) { return flag(r.country) + " " + esc(r.country === "??" ? "Unknown" : countryName(r.country)); }, function (r) { return r.visitors; }) + "</div>" +
      '<div class="vfa-panel"><h3>Cities <small>Visitors</small></h3>' + bars(d.cities, function (r) { return esc(r.city) + "<small>" + esc(r.country) + "</small>"; }, function (r) { return r.visitors; }) + "</div>" +
      '<div class="vfa-panel"><h3>Devices <small>Visitors</small></h3>' + bars(d.devices, function (r) { return esc(r.label); }, function (r) { return r.visitors; }) +
      '<h3 style="margin-top:18px">Browsers <small>Visitors</small></h3>' + bars(d.browsers, function (r) { return esc(r.label); }, function (r) { return r.visitors; }, { limit: 6 }) +
      '<h3 style="margin-top:18px">Operating systems <small>Visitors</small></h3>' + bars(d.systems, function (r) { return esc(r.label); }, function (r) { return r.visitors; }, { limit: 6 }) + "</div></div>";

    var hours = new Array(24).fill(0);
    d.hours.forEach(function (h) { hours[h.hour] = h.sessions; });
    var maxH = Math.max.apply(null, hours) || 1;
    html += '<div class="vfa-divider"></div><div class="vfa-panel"><h3>Busiest hours <small>Visits by hour, Lagos time</small></h3><div class="vfa-hours">' +
      hours.map(function (v, i) { return '<div style="height:' + Math.max(2, Math.round(v / maxH * 100)) + '%" title="' + String(i).padStart(2, "0") + ":00 — " + fmt(v) + ' visits"></div>'; }).join("") +
      '</div><div class="vfa-hours-axis"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00 → 23:00</span></div></div>';

    html += '<div class="vfa-divider"></div><div class="vfa-panel"><h3>Latest visits <small>Newest first</small></h3>' +
      table([{ t: "Time" }, { t: "Channel" }, { t: "Source" }, { t: "Landing page" }, { t: "Location" }, { t: "Device" }],
        d.recent.map(function (r) { return "<tr><td>" + esc(when(r.at)) + "</td><td>" + channelChip(r.channel) + "</td><td>" + esc(r.source) + (r.campaign ? '<br><small class="muted">' + esc(r.campaign) + "</small>" : "") + "</td><td>" + esc(r.path) + "</td><td>" + flag(r.country) + " " + esc([r.city, r.country].filter(Boolean).join(", ") || "Unknown") + "</td><td>" + esc([r.device, r.browser, r.os].filter(Boolean).join(" · ")) + "</td></tr>"; })) + "</div>";

    html += '<div class="vfa-divider"></div><div class="vfa-panel"><h3>Tracked link builder <small>For social posts &amp; ads</small></h3>' +
      '<p class="muted" style="margin:0">Add these tags to links you post so each post, page or ad shows up separately under Campaigns.</p>' +
      '<div class="vfa-utm"><label>Page<input id="utm-page" value="/" placeholder="/website-builder"></label>' +
      '<label>Source<select id="utm-source"><option>instagram</option><option>facebook</option><option>tiktok</option><option>whatsapp</option><option>x</option><option>telegram</option><option>youtube</option><option>linkedin</option><option>newsletter</option><option>google</option></select></label>' +
      '<label>Medium<select id="utm-medium"><option value="social">social (free post)</option><option value="paid_social">paid_social (ad)</option><option value="cpc">cpc (search ad)</option><option value="email">email</option><option value="influencer">influencer</option></select></label>' +
      '<label>Campaign<input id="utm-campaign" placeholder="december_promo"></label><button class="admin-btn vfa-btn-ink" id="utm-build" type="button">Build link</button></div>' +
      '<div class="vfa-utm-out"><input id="utm-out" readonly placeholder="Your tracked link appears here"><button class="admin-btn" id="utm-copy" type="button">Copy</button></div></div>';

    html += '<p class="admin-foot">Updated ' + esc(when(d.updatedAt)) + ". Bots and automated checks are excluded. Visits from preview deployments are not recorded. No IP addresses are stored.</p>";
    $("vfa-analytics").innerHTML = html;

    var build = function () {
      var page = $("utm-page").value.trim() || "/";
      if (!page.startsWith("/")) page = "/" + page;
      var url = new URL(page, location.origin);
      url.searchParams.set("utm_source", $("utm-source").value);
      url.searchParams.set("utm_medium", $("utm-medium").value);
      var campaign = $("utm-campaign").value.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "_");
      if (campaign) url.searchParams.set("utm_campaign", campaign);
      $("utm-out").value = url.href;
    };
    $("utm-build").addEventListener("click", build);
    $("utm-copy").addEventListener("click", function () { build(); var o = $("utm-out"); (navigator.clipboard ? navigator.clipboard.writeText(o.value) : Promise.reject()).catch(function () { o.select(); document.execCommand("copy"); }); $("utm-copy").textContent = "Copied ✓"; setTimeout(function () { $("utm-copy").textContent = "Copy"; }, 1600); });
  }

  $("vfa-range").addEventListener("click", function (event) {
    var b = event.target.closest("button[data-days]");
    if (!b) return;
    range = Number(b.getAttribute("data-days"));
    this.querySelectorAll("button").forEach(function (x) { x.classList.toggle("is-active", x === b); });
    loadAnalytics();
  });

  /* ---------------- Referrals ---------------- */
  function payoutDetails(p) {
    var d = p.details || {};
    if (p.method === "bank") return "<b>Bank transfer</b><br>" + esc(d.bankName) + " · <code>" + esc(d.accountNumber) + "</code><br>" + esc(d.accountName) + (d.country ? " · " + esc(d.country) : "");
    return "<b>USDT " + esc(d.network) + "</b><br><code>" + esc(d.address) + "</code>";
  }

  function loadReferrals() {
    loaded.referrals = true;
    var root = $("vfa-referrals");
    root.innerHTML = '<div class="empty">Loading the referral program…</div>';
    getJson("/api/admin/referrals").then(function (res) {
      if (!res.ok) { root.innerHTML = '<div class="admin-alert readiness-warn">' + esc(res.data.error || "Referral data is unavailable.") + "</div>"; return; }
      renderReferrals(res.data);
    }).catch(function () { root.innerHTML = '<div class="admin-alert readiness-warn">Referral data could not be loaded.</div>'; });
  }

  function renderReferrals(d) {
    var s = d.summary;
    $("vfa-ref-pct").textContent = d.rules.upliftPercent;
    var open = d.payouts.filter(function (p) { return p.status === "requested"; });
    var html = '<div class="vfa-kpis cols-5">' +
      '<article class="vfa-kpi"><span>Referrers</span><strong>' + fmt(s.referrers) + "</strong><small>" + fmt(s.referredCustomers) + " referred customers</small></article>" +
      '<article class="vfa-kpi"><span>Referred orders</span><strong>' + fmt(s.orders) + "</strong><small>" + money(s.salesCents) + " order value</small></article>" +
      '<article class="vfa-kpi"><span>Clearing</span><strong>' + money(s.pendingCents) + "</strong><small>Within the " + d.rules.holdDays + "-day hold</small></article>" +
      '<article class="vfa-kpi gold"><span>Payouts requested</span><strong>' + money(s.requestedCents) + "</strong><small>" + fmt(open.length) + " awaiting payment</small></article>" +
      '<article class="vfa-kpi green"><span>Paid out</span><strong>' + money(s.paidCents) + "</strong><small>" + money(s.owedCents) + " earned, not yet requested</small></article></div>";

    html += '<div class="vfa-panel"><h3>Payout requests <small>Pay by bank or USDT, then mark paid</small></h3>' +
      table([{ t: "Requested" }, { t: "Referrer" }, { t: "Amount", num: 1 }, { t: "Pay to" }, { t: "Status" }, { t: "Action" }],
        d.payouts.map(function (p) {
          var action = p.status === "requested"
            ? '<div class="vfa-actions"><button class="admin-btn vfa-btn-ink" data-payout="' + p.id + '" data-act="mark_paid" type="button">Mark paid</button><button class="admin-btn" data-payout="' + p.id + '" data-act="reject" type="button">Decline</button></div>'
            : (p.note ? '<small class="muted">' + esc(p.note) + "</small>" : "—");
          return "<tr><td>" + esc(day(p.createdAt)) + "</td><td><b>" + esc(p.name || p.email) + '</b><br><small class="muted">' + esc(p.email) + (p.code ? " · " + esc(p.code) : "") + '</small></td><td class="num"><b>' + money(p.amountCents) + '</b></td><td class="vfa-payout-details">' + payoutDetails(p) +
            '</td><td><span class="status ' + esc(p.status) + '">' + esc(p.status === "requested" ? "awaiting payment" : p.status) + "</span>" + (p.paidAt ? '<br><small class="muted">' + esc(day(p.paidAt)) + "</small>" : "") + "</td><td>" + action + "</td></tr>";
        })) + "</div>";

    html += '<div class="vfa-divider"></div><div class="vfa-panel"><h3>Referrers <small>Performance</small></h3>' +
      table([{ t: "Referrer" }, { t: "Code" }, { t: "Visitors", num: 1 }, { t: "Sign-ups", num: 1 }, { t: "Orders", num: 1 }, { t: "Order value", num: 1 }, { t: "Clearing", num: 1 }, { t: "Available", num: 1 }, { t: "Paid", num: 1 }],
        d.referrers.map(function (r) { return "<tr><td><b>" + esc(r.name || r.email) + '</b><br><small class="muted">' + esc(r.email) + "</small></td><td><code>" + esc(r.code) + '</code></td><td class="num">' + fmt(r.visitors) + '</td><td class="num">' + fmt(r.signups) + '</td><td class="num">' + fmt(r.orders) + '</td><td class="num">' + money(r.salesCents) + '</td><td class="num">' + money(r.pendingCents) + '</td><td class="num"><b>' + money(r.availableCents) + '</b></td><td class="num">' + money(r.paidCents) + "</td></tr>"; })) + "</div>";

    html += '<div class="vfa-divider"></div><div class="vfa-panel"><h3>Referred orders <small>Customer paid · order value · commission</small></h3>' +
      table([{ t: "Date" }, { t: "Order" }, { t: "Customer" }, { t: "Referrer" }, { t: "Customer paid", num: 1 }, { t: "Order value", num: 1 }, { t: "Commission", num: 1 }, { t: "Status" }],
        d.commissions.map(function (c) { return "<tr><td>" + esc(day(c.createdAt)) + "</td><td><b>" + esc(c.orderNumber) + '</b><br><small class="muted">' + esc(c.product) + "</small></td><td>" + esc(c.customer) + "</td><td>" + esc(c.referrer) + '</td><td class="num">' + money(c.customerPaidCents) + '</td><td class="num">' + money(c.orderValueCents) + '</td><td class="num"><b>' + money(c.commissionCents) + '</b></td><td><span class="status ' + esc(c.status) + '">' + esc(c.status === "pending" ? "clearing" : c.status) + "</span></td></tr>"; })) +
      '<p class="vfa-note">“Customer paid” includes VAT where it applies. Commission equals the referral allowance collected on the order; referrers see only the order value and their commission. Commissions clear ' + d.rules.holdDays + " days after an order completes; failed or refunded orders are cancelled automatically. Minimum payout " + money(d.rules.minPayoutCents) + ".</p></div>";

    $("vfa-referrals").innerHTML = html;
    updateBadge(open.length);
  }

  function updateBadge(count) {
    var badge = $("vfa-payout-badge");
    if (!badge) return;
    badge.hidden = !count;
    badge.textContent = count;
  }

  document.addEventListener("click", function (event) {
    var b = event.target.closest("button[data-payout]");
    if (!b) return;
    var act = b.getAttribute("data-act");
    var note = "";
    if (act === "mark_paid") {
      note = window.prompt("Payment reference (optional) — e.g. bank transfer reference or USDT transaction hash:", "") ;
      if (note === null) return;
    } else {
      note = window.prompt("Reason for declining (the referrer will see this):", "");
      if (!note) return;
    }
    b.disabled = true;
    getJson("/api/admin/referrals", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ action: act, payoutId: Number(b.getAttribute("data-payout")), note: note }) })
      .then(function (res) { if (!res.ok) throw new Error(res.data.error || "The payout could not be updated."); loadReferrals(); })
      .catch(function (e) { window.alert(e.message); b.disabled = false; });
  });

  /* ---------------- Overview snapshot ---------------- */
  function loadSnapshot() {
    getJson("/api/admin/analytics?days=7").then(function (res) {
      if (!res.ok) { $("vfa-snap-visitors-note").textContent = res.data.error || "Analytics unavailable"; return; }
      var d = res.data;
      $("vfa-snap-visitors").textContent = fmt(d.totals.visitors);
      $("vfa-snap-visitors-note").textContent = fmt(d.totals.pageviews) + " page views · " + fmt(d.totals.clicks) + " clicks";
      $("vfa-snap-live").textContent = fmt(d.totals.liveVisitors);
      var top = d.channels[0];
      $("vfa-snap-source").textContent = top ? top.channel : "—";
      $("vfa-snap-source-note").textContent = top ? fmt(top.sessions) + " visits" : "No visits yet";
    }).catch(function () {});
    getJson("/api/admin/referrals").then(function (res) {
      if (!res.ok) { $("vfa-snap-owed-note").textContent = res.data.error ? "Not available yet" : ""; return; }
      var s = res.data.summary;
      $("vfa-snap-owed").textContent = money(s.requestedCents);
      var open = res.data.payouts.filter(function (p) { return p.status === "requested"; }).length;
      $("vfa-snap-owed-note").textContent = open + " request" + (open === 1 ? "" : "s") + " awaiting payment";
      updateBadge(open);
      if (!loaded.referrals) { /* keep the detailed view lazy */ }
    }).catch(function () {});
  }

  $("refresh").addEventListener("click", function () {
    loadSnapshot();
    if (loaded.analytics) loadAnalytics();
    if (loaded.referrals) loadReferrals();
  });

  show(viewFromHash());
  loadSnapshot();
})();
