// VerifyFlow storefront delights: festive season mode, the "What do you need today?" concierge,
// the real-time "Live on VerifyFlow" section and delivery toasts. Everything shown is real data
// from /api/live-activity; nothing appears when there is nothing real to show.
(function () {
  "use strict";
  if (window.__vfDelight) return;
  window.__vfDelight = true;
  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var esc = function (v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    sget: function (k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
    sset: function (k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} }
  };

  /* ------------------------------------------------------------------ */
  /* Festive season: 1 December – 6 January (Lagos time)                */
  /* ------------------------------------------------------------------ */
  function lagosNow() { return new Date(Date.now() + 60 * 60 * 1000); } // UTC+1, no DST
  function festive() {
    if (window.__vfXmas) return; // December: the Christmas theme (vf-christmas.js) takes over
    var d = lagosNow(), m = d.getUTCMonth(), day = d.getUTCDate();
    if (!(m === 11 || (m === 0 && day <= 6))) return;
    var seasonYear = m === 11 ? d.getUTCFullYear() + 1 : d.getUTCFullYear();
    if (store.get("vf_festive_off") === String(seasonYear)) return;
    var newYear = Date.UTC(seasonYear, 0, 1, 0, 0, 0) - 60 * 60 * 1000; // midnight in Lagos

    var ribbon = document.createElement("div");
    ribbon.className = "vf-festive";
    ribbon.setAttribute("role", "note");
    ribbon.innerHTML = '<span class="vf-festive-spark" aria-hidden="true">✦</span><span class="vf-festive-text"></span><button type="button" class="vf-festive-close" aria-label="Hide festive greeting">×</button>';
    var anchor = document.querySelector(".vf-announce, .announcement");
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(ribbon, anchor.nextSibling);
    else document.body.insertBefore(ribbon, document.body.firstChild);
    var text = ribbon.querySelector(".vf-festive-text");
    var pad = function (n) { return (n < 10 ? "0" : "") + n; };
    function tick() {
      var left = newYear - Date.now();
      if (left <= 0) {
        text.innerHTML = "<b>Happy New Year " + seasonYear + "!</b> Thank you for growing with VerifyFlow 🎉";
        return;
      }
      var s = Math.floor(left / 1000), dd = Math.floor(s / 86400), hh = Math.floor(s % 86400 / 3600), mm = Math.floor(s % 3600 / 60), ss = s % 60;
      text.innerHTML = "<b>Season's greetings from VerifyFlow</b><span class=\"vf-festive-sep\">·</span><span class=\"vf-festive-count\">" + seasonYear +
        " in <i>" + dd + "d</i> <i>" + pad(hh) + "h</i> <i>" + pad(mm) + "m</i> <i>" + pad(ss) + "s</i></span>";
    }
    tick();
    var timer = setInterval(tick, 1000);
    var stopSnow = reduceMotion ? function () {} : snow();
    ribbon.querySelector(".vf-festive-close").addEventListener("click", function () {
      store.set("vf_festive_off", String(seasonYear));
      clearInterval(timer);
      stopSnow();
      ribbon.remove();
    });
  }

  function snow() {
    var canvas = document.createElement("canvas");
    canvas.className = "vf-snow";
    canvas.setAttribute("aria-hidden", "true");
    document.body.appendChild(canvas);
    var ctx = canvas.getContext("2d");
    if (!ctx) return function () {};
    var dpr = Math.min(2, window.devicePixelRatio || 1), W = 0, H = 0, flakes = [], running = true, raf = 0;
    function size() {
      W = window.innerWidth; H = window.innerHeight;
      canvas.width = W * dpr; canvas.height = H * dpr;
      canvas.style.width = W + "px"; canvas.style.height = H + "px";
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var count = Math.round(Math.min(90, W / 16));
      flakes = [];
      for (var i = 0; i < count; i += 1) flakes.push(make(true));
    }
    function make(anywhere) {
      return { x: Math.random() * W, y: anywhere ? Math.random() * H : -10, r: 0.8 + Math.random() * 2.2, v: 0.35 + Math.random() * 0.9, w: Math.random() * Math.PI * 2, lime: Math.random() < 0.18 };
    }
    function frame() {
      if (!running) return;
      var fade = Math.max(0, 1 - window.scrollY / 900);
      canvas.style.opacity = String(fade);
      ctx.clearRect(0, 0, W, H);
      if (fade > 0.02 && document.visibilityState === "visible") {
        for (var i = 0; i < flakes.length; i += 1) {
          var f = flakes[i];
          f.y += f.v; f.w += 0.01; f.x += Math.sin(f.w) * 0.35;
          if (f.y > H + 5) flakes[i] = make(false);
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
          ctx.fillStyle = f.lime ? "rgba(200,240,0,.75)" : "rgba(255,255,255,.8)";
          ctx.fill();
        }
      }
      raf = requestAnimationFrame(frame);
    }
    size();
    window.addEventListener("resize", size, { passive: true });
    raf = requestAnimationFrame(frame);
    return function () { running = false; cancelAnimationFrame(raf); canvas.remove(); window.removeEventListener("resize", size); };
  }

  /* ------------------------------------------------------------------ */
  /* Concierge: "What do you need today?"                               */
  /* ------------------------------------------------------------------ */
  var D = "/dashboard";
  var link = function (category, search) { return D + "?category=" + category + (search ? "&search=" + encodeURIComponent(search) : "") + "#catalogue"; };
  var GOALS = {
    otp: { title: "Which app is the code for?", options: [["WhatsApp", link("sms", "WhatsApp")], ["Telegram", link("sms", "Telegram")], ["Google / Gmail", link("sms", "Google")], ["TikTok", link("sms", "TikTok")], ["Facebook", link("sms", "Facebook")], ["Instagram", link("sms", "Instagram")], ["OpenAI / ChatGPT", link("sms", "OpenAI")], ["Another app", link("sms")]] },
    social: { title: "Which platform do you want to grow?", options: [["Instagram", link("marketing", "Instagram")], ["TikTok", link("marketing", "TikTok")], ["YouTube", link("marketing", "YouTube")], ["Facebook", link("marketing", "Facebook")], ["X (Twitter)", link("marketing", "Twitter")], ["Telegram", link("marketing", "Telegram")], ["Spotify", link("marketing", "Spotify")], ["See everything", link("marketing")]] },
    number: { title: "How long do you need the number?", options: [["A few days or weeks", link("rentals")], ["Every month (dedicated)", link("dedicated")], ["Just one code", link("sms")]] },
    business: { title: "What does your business need?", options: [["A website, built by AI", "/website-builder"], ["A domain name", "/domains"], ["Business email", "/business-email"], ["Hosting & servers", "/hosting"]] },
    privacy: { title: "What will you use it for?", options: [["Mobile IP for apps & automation", link("proxies")], ["A cloud server / RDP", link("rdp")]] },
    earn: { title: "Earn cash with VerifyFlow", options: [["Get my referral link", "/referrals"], ["How referrals work", "/referrals#how"]] }
  };
  function concierge() {
    var root = document.getElementById("vf-concierge");
    if (!root) return;
    var panel = root.querySelector(".vf-cg-step");
    var title = root.querySelector(".vf-cg-step-title");
    var list = root.querySelector(".vf-cg-options");
    root.addEventListener("click", function (event) {
      var b = event.target.closest("[data-goal]");
      if (!b) return;
      var goal = GOALS[b.getAttribute("data-goal")];
      if (!goal) return;
      root.querySelectorAll("[data-goal]").forEach(function (x) { x.classList.toggle("is-active", x === b); x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
      title.textContent = goal.title;
      list.innerHTML = goal.options.map(function (o) { return '<a class="vf-cg-option" href="' + esc(o[1]) + '" data-track="Concierge: ' + esc(o[0]) + '">' + esc(o[0]) + '<span aria-hidden="true">→</span></a>'; }).join("");
      panel.hidden = false;
      panel.classList.remove("is-in"); void panel.offsetWidth; panel.classList.add("is-in");
      if (window.innerWidth < 760) panel.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "nearest" });
    });
  }

  /* ------------------------------------------------------------------ */
  /* Live on VerifyFlow + delivery toasts                               */
  /* ------------------------------------------------------------------ */
  function ago(iso) {
    var s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
    if (s < 90) return "just now";
    if (s < 3600) return Math.round(s / 60) + " min ago";
    if (s < 86400) { var h = Math.round(s / 3600); return h + " hour" + (h === 1 ? "" : "s") + " ago"; }
    var d = Math.round(s / 86400); return d + " day" + (d === 1 ? "" : "s") + " ago";
  }
  var TOPIC_LINKS = { "OTP codes": link("sms"), "Social boosters": link("marketing"), "Number rentals": link("rentals"), "Dedicated numbers": link("dedicated"), "Mobile proxies": link("proxies"), "Cloud servers": link("rdp"), "Domains": "/domains", "Business email": "/business-email", "Hosting": "/hosting" };
  var SOCIAL = ["Instagram", "TikTok", "YouTube", "Facebook", "X (Twitter)", "Spotify", "Twitch", "LinkedIn", "Discord", "Threads", "Snapchat", "Pinterest", "SoundCloud", "Reddit", "Kick", "Audiomack", "Website"];
  function topicLink(topic) {
    if (TOPIC_LINKS[topic]) return TOPIC_LINKS[topic];
    if (SOCIAL.indexOf(topic) >= 0) return link("marketing", topic === "X (Twitter)" ? "Twitter" : topic);
    return link("sms", topic);
  }

  function live(data) {
    var root = document.getElementById("vf-live");
    if (!root) return;
    var recent = data.recent || [], trending = data.trending || [];
    var showFeed = recent.length >= 3, showTrend = trending.length >= 2, showBrowsing = data.browsingNow >= 2, showWeek = data.deliveredThisWeek >= 10;
    if (!showFeed && !showTrend && !showBrowsing && !showWeek) return;
    var stats = "";
    if (showBrowsing) stats += '<span class="vf-live-stat"><i class="vf-live-dot"></i><b>' + data.browsingNow + "</b> people browsing now</span>";
    if (showWeek) stats += '<span class="vf-live-stat"><b>' + Number(data.deliveredThisWeek).toLocaleString() + "</b> orders delivered this week</span>";
    root.querySelector(".vf-live-stats").innerHTML = stats;
    var feed = root.querySelector(".vf-live-feed");
    if (showFeed) {
      feed.innerHTML = recent.slice(0, 6).map(function (r, i) {
        return '<li style="--i:' + i + '"><span class="vf-live-icon" aria-hidden="true">' + esc(r.icon) + '</span><span class="vf-live-what"><b>' + esc(r.label) + "</b>" + (r.detail ? "<small>" + esc(r.detail) + "</small>" : "") +
          '</span><span class="vf-live-when"><span class="vf-live-check" aria-hidden="true">✓</span> Delivered ' + esc(ago(r.at)) + "</span></li>";
      }).join("");
    } else feed.closest(".vf-live-col").hidden = true;
    var chips = root.querySelector(".vf-live-trending");
    if (showTrend) {
      chips.innerHTML = trending.map(function (t, i) { return '<a href="' + esc(topicLink(t.topic)) + '" class="vf-live-chip" data-track="Trending: ' + esc(t.topic) + '"><span>#' + (i + 1) + "</span>" + esc(t.topic) + "</a>"; }).join("");
    } else chips.closest(".vf-live-col").hidden = true;
    root.hidden = false;
  }

  function toasts(data) {
    var recent = (data.recent || []).slice(0, 8);
    if (recent.length < 3 || store.sget("vf_toasts_off") === "1") return;
    var shown = Number(store.sget("vf_toasts_shown") || 0);
    if (shown >= 4) return;
    var box = document.createElement("div");
    box.className = "vf-toast";
    box.setAttribute("role", "status");
    box.setAttribute("aria-live", "polite");
    document.body.appendChild(box);
    var index = shown % recent.length;
    function show() {
      if (shown >= 4 || store.sget("vf_toasts_off") === "1") return;
      var r = recent[index % recent.length];
      index += 1; shown += 1; store.sset("vf_toasts_shown", String(shown));
      box.innerHTML = '<span class="vf-toast-icon" aria-hidden="true">✓</span><span class="vf-toast-body"><b>' + esc(r.label) + "</b><small>Delivered " + esc(ago(r.at)) + (r.detail ? " · " + esc(r.detail) : "") +
        '</small></span><button type="button" class="vf-toast-close" aria-label="Hide delivery updates">×</button>';
      box.querySelector(".vf-toast-close").addEventListener("click", function () { store.sset("vf_toasts_off", "1"); box.classList.remove("is-on"); });
      box.classList.add("is-on");
      setTimeout(function () { box.classList.remove("is-on"); }, 6500);
      if (shown < 4) setTimeout(show, 28000);
    }
    setTimeout(show, 12000);
  }

  function loadLive() {
    if (!document.getElementById("vf-live") && !document.body.hasAttribute("data-vf-toasts")) return;
    fetch("/api/live-activity", { headers: { Accept: "application/json" } })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (!data || !data.ok) return;
        try { live(data); } catch (e) {}
        if (document.body.hasAttribute("data-vf-toasts")) try { toasts(data); } catch (e) {}
      })
      .catch(function () {});
  }

  function start() {
    try { festive(); } catch (e) {}
    try { concierge(); } catch (e) {}
    var run = function () { try { loadLive(); } catch (e) {} };
    if (document.readyState === "complete") setTimeout(run, 600);
    else window.addEventListener("load", function () { setTimeout(run, 600); }, { once: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
