// VerifyFlow first-party analytics: page views and link/button clicks, sent to /api/analytics/collect.
// No third-party trackers. The server works out the traffic source, country and device;
// visitor and session IDs are random first-party cookies set by the server.
(function () {
  "use strict";
  if (window.__vfAnalytics) return;
  window.__vfAnalytics = true;

  // Vercel Web Analytics: daily visitors and page views in the Vercel dashboard, once Analytics is enabled
  // for this project there. Same-origin script, so no third-party tracker is added.
  if (!document.querySelector('script[src="/_vercel/insights/script.js"]')) {
    var vercelInsights = document.createElement("script");
    vercelInsights.defer = true;
    vercelInsights.src = "/_vercel/insights/script.js";
    (document.head || document.documentElement).appendChild(vercelInsights);
  }

  // Customers who arrived through a referral link get the referral price list for catalogue and quote requests.
  var PRICED = { "/api/catalog": 1, "/api/marketing-catalog": 1, "/api/proxies/catalog": 1, "/api/proxies/quote": 1, "/api/cloudzy/catalog": 1, "/api/cloudzy/quote": 1, "/api/business-email/overview": 1 };
  if (/(?:^|;\s*)vf_rp=1(?:;|$)/.test(document.cookie) && typeof window.fetch === "function") {
    window.__vfPriceList = "rp:";
    var nativeFetch = window.fetch;
    window.fetch = function (input, init) {
      try {
        var raw = typeof input === "string" ? input : (input && typeof input.href === "string" ? input.href : null);
        if (raw) {
          var url = new URL(raw, location.href);
          if (url.origin === location.origin && PRICED[url.pathname]) {
            url.searchParams.set("rp", "1");
            input = url.pathname + url.search;
          }
        }
      } catch (e) {}
      return nativeFetch.call(this, input, init);
    };
  }

  var endpoint = "/api/analytics/collect";
  var nav = navigator;
  if (nav.webdriver) return;

  function send(payload, beacon) {
    var body = JSON.stringify(payload);
    try {
      if (beacon && nav.sendBeacon) {
        if (nav.sendBeacon(endpoint, new Blob([body], { type: "application/json" }))) return;
      }
      fetch(endpoint, { method: "POST", credentials: "same-origin", keepalive: true, headers: { "Content-Type": "application/json" }, body: body }).catch(function () {});
    } catch (e) {}
  }

  function pageview() {
    send({
      type: "pageview",
      url: location.href,
      path: location.pathname,
      title: document.title.slice(0, 160),
      referrer: document.referrer || ""
    }, false);
  }

  function label(el) {
    var text = (el.getAttribute("data-track") || el.getAttribute("aria-label") || el.innerText || el.value || el.title || "").replace(/\s+/g, " ").trim();
    return text.slice(0, 120);
  }

  document.addEventListener("click", function (event) {
    var el = event.target && event.target.closest ? event.target.closest("a[href],button,[data-track],[role=button]") : null;
    if (!el) return;
    var href = el.tagName === "A" ? el.href : (el.getAttribute("data-href") || "");
    var kind = "button";
    if (el.tagName === "A") {
      if (/^mailto:/i.test(href)) kind = "email";
      else if (/^tel:/i.test(href)) kind = "phone";
      else if (/wa\.me|whatsapp/i.test(href)) kind = "whatsapp";
      else {
        try { kind = new URL(href, location.href).origin === location.origin ? "internal" : "outbound"; } catch (e) { kind = "link"; }
      }
    }
    send({ type: "click", url: location.href, path: location.pathname, title: document.title.slice(0, 160), linkUrl: String(href).slice(0, 500), linkText: label(el), linkKind: kind }, true);
  }, { capture: true, passive: true });

  if (document.visibilityState === "prerender") {
    document.addEventListener("visibilitychange", function once() {
      if (document.visibilityState !== "prerender") { document.removeEventListener("visibilitychange", once); pageview(); }
    });
  } else {
    pageview();
  }
})();
