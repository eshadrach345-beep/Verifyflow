// VerifyFlow storefront: live "from" prices on the service tiles and live
// registration prices on the domain extension chips. Prices come only from
// the live catalogues; nothing is shown until a real price is known.
(() => {
  "use strict";
  const money = cents => {
    const value = Number(cents);
    if (!Number.isFinite(value) || value <= 0) return "";
    try { return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value / 100); }
    catch { return "$" + (value / 100).toFixed(2); }
  };
  const setPrice = (key, cents, unit) => {
    const label = money(cents);
    if (!label) return;
    document.querySelectorAll('[data-price-for="' + key + '"]').forEach(node => {
      const suffix = unit ?? node.dataset.unit ?? "";
      node.innerHTML = "";
      const from = document.createElement("small"); from.textContent = "From";
      const amount = document.createElement("b"); amount.textContent = label;
      node.append(from, amount);
      if (suffix) { const per = document.createElement("small"); per.textContent = suffix; node.append(per); }
    });
  };
  const minCents = (items, read) => {
    let best = Infinity;
    for (const item of Array.isArray(items) ? items : []) {
      if (item && (item.available === false || item.inStock === false)) continue;
      const value = Number(read(item));
      if (Number.isFinite(value) && value > 0 && value < best) best = value;
    }
    return best === Infinity ? null : best;
  };
  const itemCents = item => item.priceCents ?? item.retailPriceCents ?? item.salePriceCents ??
    minCents(item.durations, d => d.priceCents);

  // ---- Service tiles: follow the catalogue the page already loads ----
  let lastCatalogue = null, lastMarketingCount = -1, scheduled = false;
  function updateTiles(catalogue) {
    const sections = catalogue?.sections || {};
    const marketing = sections.marketing?.items || [];
    if (catalogue === lastCatalogue && marketing.length === lastMarketingCount) return;
    lastCatalogue = catalogue; lastMarketingCount = marketing.length;
    setPrice("sms", minCents(sections.sms?.items, itemCents));
    setPrice("rentals", minCents(sections.rentals?.items, itemCents));
    setPrice("dedicated", minCents(sections.dedicated?.items, itemCents));
    setPrice("proxies", minCents(sections.proxies?.items, itemCents));
    if (marketing.length) setPrice("marketing", minCents(marketing, item => item.pricePer1000Minor));
    const hosting = [...(sections.hosting?.items || []), ...(sections.rdp?.items || [])];
    setPrice("hosting", minCents(hosting, itemCents));
  }
  document.addEventListener("vf:catalogue", event => {
    if (scheduled) return;
    scheduled = true;
    const run = () => { scheduled = false; try { updateTiles(event.detail); } catch {} };
    (window.requestIdleCallback || (fn => setTimeout(fn, 60)))(run);
  });

  // ---- Payment methods by visitor country (IP): outside Nigeria, card + crypto only ----
  const regional = document.querySelectorAll("[data-ng-only],[data-intl-text]");
  if (regional.length) {
    const applyRegion = options => {
      if (!options || options.nigeria !== false) return;
      document.querySelectorAll("[data-ng-only]").forEach(node => { node.hidden = true; });
      document.querySelectorAll("[data-intl-text]").forEach(node => { node.textContent = node.dataset.intlText; });
    };
    let saved = null;
    try { saved = JSON.parse(sessionStorage.getItem("vf:payment-options:v1") || "null"); } catch {}
    if (saved && Date.now() - saved.at < 30 * 60 * 1000) applyRegion(saved.options);
    else fetch("/api/payment-options", { headers: { Accept: "application/json" }, cache: "no-store" })
      .then(response => response.json())
      .then(data => {
        if (!data || !data.ok) return;
        const options = { nigeria: data.nigeria, country: data.country };
        try { sessionStorage.setItem("vf:payment-options:v1", JSON.stringify({ at: Date.now(), options })); } catch {}
        applyRegion(options);
      })
      .catch(() => {});
  }

  // ---- Domain extension chips ----
  const chips = document.getElementById("vf-dhb-tlds");
  const wantsDomains = chips || document.querySelector('[data-price-for="domains"]');
  if (!wantsDomains) return;
  const CACHE_KEY = "vf:domain-prices:v1";
  const apply = prices => {
    if (!prices) return;
    document.querySelectorAll(".vf-dhb-tld[data-tld]").forEach(chip => {
      const cents = prices[chip.dataset.tld];
      const label = money(cents);
      const span = chip.querySelector("span");
      if (label && span) { span.textContent = label + "/yr"; chip.setAttribute("aria-label", "." + chip.dataset.tld + " from " + label + " per year"); }
    });
    if (prices.com) setPrice("domains", prices.com);
  };
  try {
    const saved = JSON.parse(sessionStorage.getItem(CACHE_KEY) || "null");
    if (saved && Date.now() - saved.at < 60 * 60 * 1000) { apply(saved.prices); return; }
  } catch {}
  const load = async () => {
    try {
      const response = await fetch("/api/domains/catalog", { headers: { Accept: "application/json" } });
      const data = await response.json();
      if (!response.ok || !data.ok || !Array.isArray(data.items)) return;
      const prices = {};
      for (const item of data.items) {
        const tld = String(item.tld || "").toLowerCase().replace(/^\./, "");
        const usd = Number(item.retailRegistrationUsd);
        if (tld && item.registrationSupported && Number.isFinite(usd) && usd > 0) prices[tld] = Math.round(usd * 100);
      }
      apply(prices);
      try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), prices })); } catch {}
    } catch {}
  };
  // Wait until the page has settled so the domain prices never slow down the catalogue.
  if (document.readyState === "complete") setTimeout(load, 400);
  else window.addEventListener("load", () => setTimeout(load, 400), { once: true });
})();
