"use strict";
// VerifyFlow Website Builder renderer. Draws a site from its JSON description
// using DOM APIs only (never innerHTML with customer data), so every page is
// safe to publish. Used by the builder preview and by published sites (/s/...).
(function (global) {
  var SVG_NS = "http://www.w3.org/2000/svg";
  var ICONS = {
    star: "M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z",
    shield: "M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6zM8.5 12l2.5 2.5 4.5-5",
    heart: "M12 20s-7-4.4-9-9a4.8 4.8 0 0 1 9-3 4.8 4.8 0 0 1 9 3c-2 4.6-9 9-9 9z",
    clock: "M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M12 7v5l3 2",
    truck: "M2 6h12v10H2zM14 9h4.5l3.5 3.5V16h-8M4.5 18.5a2 2 0 1 0 4 0 2 2 0 1 0-4 0M15.5 18.5a2 2 0 1 0 4 0 2 2 0 1 0-4 0",
    chat: "M4 5h16v11H9l-5 4zM8 9.5h8M8 12.5h5",
    leaf: "M5 19c0-9 6-14 15-14 0 9-5 15-14 15M5 19l7-7",
    bolt: "M13 2L4 14h7l-1 8 9-12h-7z",
    check: "M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M8 12.5l2.8 2.8L16.5 9.5",
    phone: "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z",
    map: "M12 21s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12zM9.5 9a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0",
    calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
    users: "M5 7a4 4 0 1 0 8 0 4 4 0 1 0-8 0M2 21c0-4 3-6 7-6s7 2 7 6M16 3.5a4 4 0 0 1 0 7.5M22 21c0-3-1.5-5-4-5.6",
    camera: "M4 8h3l2-3h6l2 3h3v12H4zM8.5 13.5a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0",
    cart: "M3 4h2l2.4 11h11L21 8H6.2M8 20a1 1 0 1 0 2 0 1 1 0 1 0-2 0M17 20a1 1 0 1 0 2 0 1 1 0 1 0-2 0",
    tool: "M14 7a5 5 0 0 1 6.5 6.5l-7.5 7.5-3-3 7.5-7.5M14 7L4 17l3 3",
    book: "M4 5a2 2 0 0 1 2-2h14v16H6a2 2 0 0 0-2 2zM4 19V5M8 7h8M8 11h6",
    sparkle: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z",
    home: "M3 11l9-7 9 7M5 10v10h14V10M10 20v-6h4v6",
    briefcase: "M3 7h18v13H3zM8 7V4h8v3M3 13h18",
    gift: "M3 9h18v4H3zM5 13v8h14v-8M12 9v12M12 9C10 5 7 5 7 7s5 2 5 2 5 0 5-2-3-2-5 2",
    globe: "M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M3 12h18M12 3c2.5 2.7 3.5 5.7 3.5 9s-1 6.3-3.5 9c-2.5-2.7-3.5-5.7-3.5-9s1-6.3 3.5-9z",
    award: "M6 9a6 6 0 1 0 12 0 6 6 0 1 0-12 0M8.5 14L7 21l5-3 5 3-1.5-7",
    coffee: "M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 10h1.5a2.5 2.5 0 0 1 0 5H17M8 3v3M12 3v3",
    scissors: "M3 6a3 3 0 1 0 6 0 3 3 0 1 0-6 0M3 18a3 3 0 1 0 6 0 3 3 0 1 0-6 0M8.5 7.5L20 18M8.5 16.5L20 6",
    music: "M9 18V5l11-2v13M3 18a3 3 0 1 0 6 0 3 3 0 1 0-6 0M14 16a3 3 0 1 0 6 0 3 3 0 1 0-6 0",
    mail: "M3 5h18v14H3zM3 6l9 7 9-7",
    plane: "M10.5 21l1.5-6-6 1-2-2 7-3 2-7h2l1 7 6 2v2l-6-1-1 6z",
    ship: "M3 17l2 4h14l2-4-9-3zM6 14V9h12v5M10 9V5h4v4",
    box: "M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10",
    bank: "M3 10l9-6 9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18",
    chart: "M4 20V4M4 20h16M8 16l4-5 3 3 5-7",
    lock: "M6 11h12v10H6zM8.5 11V7.5a3.5 3.5 0 0 1 7 0V11",
    card: "M3 6h18v12H3zM3 10h18M7 15h4",
    percent: "M5 19L19 5M6.5 8a1.5 1.5 0 1 0 0-.01M17.5 16a1.5 1.5 0 1 0 0-.01",
    wallet: "M4 7h14a2 2 0 0 1 2 2v9H4zM4 7l11-3v3M16 13h.01",
    key: "M14 10a4 4 0 1 0-1.2 2.8L21 21M17 17l2-2",
    car: "M3 16v-4l2-5h14l2 5v4zM3 16v2M21 16v2M7 13h.01M17 13h.01",
    building: "M5 21V4h10v17M15 9h4v12M8 8h4M8 12h4M8 16h4M3 21h18",
    cross: "M9 3h6v6h6v6h-6v6H9v-6H3V9h6z",
    graduation: "M2 9l10-5 10 5-10 5zM6 11v5c3 2 9 2 12 0v-5",
    utensils: "M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M17 3c-2 2-2 6 0 8v10",
    target: "M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M7 12a5 5 0 1 0 10 0 5 5 0 1 0-10 0M11 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0",
    search: "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM20 20l-4.6-4.6",
    bag: "M5 8h14l-1 13H6zM9 8V6a3 3 0 0 1 6 0v2",
    minus: "M5 12h14",
    plus: "M12 5v14M5 12h14",
    trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
    telegram: "M21 4L3 11l6 2 2 6 3-4 5 4zM9 13l8-6",
    send: "M4 12l16-8-6 16-3-6zM11 14l9-10",
    menu: "M4 7h16M4 12h16M4 17h16",
    close: "M6 6l12 12M18 6L6 18",
    arrow: "M5 12h14M13 6l6 6-6 6",
    whatsapp: "M12 3a9 9 0 0 0-7.8 13.5L3 21l4.6-1.2A9 9 0 1 0 12 3zM8.8 8.2c.3-.6.6-.6.9-.6h.6c.2 0 .4 0 .6.5l.8 1.9c.1.2.1.4 0 .6l-.4.6-.4.4c-.1.1-.3.3-.1.6.2.3.8 1.4 1.8 2.2 1.2 1 2.1 1.3 2.4 1.4.3.1.5.1.6-.1l.8-1c.2-.3.4-.2.6-.1l1.8.9c.3.1.4.2.5.3.1.2.1.9-.2 1.6-.3.7-1.6 1.4-2.2 1.4-.6.1-1.2.3-4-.8-3.3-1.4-5.4-4.8-5.5-5-.2-.2-1.3-1.8-1.3-3.4 0-1.5.8-2.3 1.1-2.6z"
  };
  var SECTION_TYPES = ["hero", "features", "services", "about", "process", "stats", "testimonial", "contact", "cta", "faq", "gallery", "team", "pricing", "logos", "portfolio", "products", "newsletter", "banner", "locations", "menu", "timeline", "shop", "featured", "categories", "form", "tracking", "calculator", "rates", "map", "video", "split"];
  var CARD_TYPES = ["features", "services", "products", "portfolio", "team", "locations"];
  var SOCIAL_LABELS = { instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok", x: "X", linkedin: "LinkedIn", youtube: "YouTube" };

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null && text !== "") node.textContent = String(text);
    return node;
  }
  function icon(name, className) {
    var d = ICONS[name] || ICONS.check;
    var svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", "vf-icon" + (className ? " " + className : ""));
    var path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    if (name === "whatsapp") { path.setAttribute("fill", "currentColor"); path.setAttribute("stroke", "none"); }
    svg.appendChild(path);
    return svg;
  }
  function safeHref(value) {
    var text = String(value || "").trim();
    return /^(https:\/\/|mailto:|tel:|#|\/)/i.test(text) && text.indexOf("//") !== 0 ? text : "";
  }
  // Curated Unsplash photos, or the owner's own uploads ("media:<id>", served by VerifyFlow).
  function safeImage(value) {
    var text = String(value || "");
    var m = /^media:([0-9a-f-]{36})$/i.exec(text);
    if (m) return "/api/site-media?id=" + m[1].toLowerCase();
    try {
      var url = new URL(text);
      return url.protocol === "https:" && url.hostname === "images.unsplash.com" ? url.toString() : "";
    } catch (_) { return ""; }
  }
  function sized(url, width) {
    if (url.charAt(0) === "/") return width <= 520 ? url + "&thumb=1" : url;
    try { var u = new URL(url); u.searchParams.set("w", String(width)); return u.toString(); } catch (_) { return url; }
  }
  function image(src, alt, className, width) {
    var url = safeImage(src);
    if (!url) return null;
    var frame = el("div", className || "vf-site-image");
    var img = el("img");
    img.src = sized(url, width || 1200);
    img.alt = alt || "";
    img.loading = "lazy";
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    img.addEventListener("error", function () { frame.classList.add("is-missing"); img.remove(); });
    frame.appendChild(img);
    return frame;
  }
  function hexToRgb(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
    if (!m) return null;
    var n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function luminance(hex) {
    var rgb = hexToRgb(hex);
    if (!rgb) return 0;
    var c = rgb.map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function onColor(hex) { return luminance(hex) > 0.42 ? "#111418" : "#ffffff"; }
  function digits(value) { return String(value || "").replace(/[^0-9+]/g, ""); }
  function waLink(value) { return "https://wa.me/" + digits(value).replace(/^\+/, ""); }
  function prefersReducedMotion() {
    try { return global.matchMedia && global.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (_) { return true; }
  }

  // Links: "#id" scrolls inside the page; "/slug" or "#type" may point at another page.
  function makeLinker(site, pageIndex, options) {
    var page = site.pages[pageIndex] || site.pages[0];
    var onPage = {};
    (page.sections || []).forEach(function (s) { onPage[s.id] = s.id; if (!onPage[s.type]) onPage[s.type] = s.id; });
    function pageIndexFor(key) {
      key = String(key || "").toLowerCase();
      for (var i = 0; i < site.pages.length; i++) if (site.pages[i].slug === key) return i;
      for (var j = 0; j < site.pages.length; j++) {
        if ((site.pages[j].sections || []).some(function (s) { return s.type === key || s.id === key; })) return j;
      }
      return -1;
    }
    function pageUrl(index) {
      var target = site.pages[index];
      if (!target) return "#";
      if (typeof options.basePath === "string") return (options.basePath + (index === 0 ? "" : "/" + encodeURIComponent(target.slug))) || "/";
      return "?site=" + encodeURIComponent(options.siteSlug || "") + "&page=" + encodeURIComponent(target.slug);
    }
    function resolve(href) {
      var link = safeHref(href);
      if (!link) return { href: "#" };
      if (link.charAt(0) === "#") {
        var key = link.slice(1);
        if (onPage[key]) return { href: "#" + onPage[key] };
        var other = pageIndexFor(key);
        if (other >= 0 && other !== pageIndex) return { href: pageUrl(other), page: other };
        return { href: "#" + key };
      }
      if (link.charAt(0) === "/" && /^\/[a-z0-9-]*$/i.test(link)) {
        var slug = link.slice(1) || "home";
        var idx = slug === "home" ? 0 : pageIndexFor(slug);
        if (idx >= 0) return { href: pageUrl(idx), page: idx };
      }
      return { href: link, external: /^https:\/\//i.test(link) };
    }
    return { resolve: resolve, pageUrl: pageUrl };
  }
  function linkTo(target, label, className, linker, options) {
    var resolved = linker.resolve(target);
    var a = el("a", className, label);
    a.href = resolved.href;
    if (resolved.external) { a.target = "_blank"; a.rel = "noopener noreferrer"; }
    if (options.preview && typeof resolved.page === "number") {
      a.addEventListener("click", function (event) {
        event.preventDefault();
        if (typeof options.onPageChange === "function") options.onPageChange(resolved.page);
      });
    } else if (options.preview && resolved.href.charAt(0) !== "#") {
      a.addEventListener("click", function (event) { event.preventDefault(); });
    }
    return a;
  }
  function addButtons(parent, section, linker, options) {
    var actions = el("div", "vf-site-actions");
    if (section.buttonLabel) {
      var primary = linkTo(section.buttonUrl, section.buttonLabel, "vf-site-button", linker, options);
      primary.appendChild(icon("arrow", "vf-btn-icon"));
      actions.appendChild(primary);
    }
    if (section.secondaryButtonLabel) actions.appendChild(linkTo(section.secondaryButtonUrl, section.secondaryButtonLabel, "vf-site-button secondary", linker, options));
    if (actions.childNodes.length) parent.appendChild(actions);
  }
  function heading(section, level) {
    var head = el("div", "vf-site-head");
    if (section.eyebrow) head.appendChild(el("span", "vf-site-eyebrow", section.eyebrow));
    if (section.heading) head.appendChild(el(level || "h2", "vf-site-title", section.heading));
    if (section.body) head.appendChild(el("p", "vf-site-lead", section.body));
    return head;
  }

  function renderCards(section) {
    var items = section.items || [];
    var n = items.length;
    var grid = el("div", "vf-site-cards cols-" + (n <= 2 ? 2 : n === 4 || n >= 7 ? 4 : 3));
    items.forEach(function (item, index) {
      var card = el("article", "vf-site-card vf-reveal");
      var visual = image(item.imageUrl, item.imageAlt || item.title, "vf-site-card-image", 800);
      if (visual) card.appendChild(visual);
      var body = el("div", "vf-site-card-body");
      if (!visual) {
        var badge = el("span", "vf-site-card-icon");
        if (item.icon) badge.appendChild(icon(item.icon));
        else badge.textContent = String(index + 1).padStart(2, "0");
        body.appendChild(badge);
      }
      if (item.label) body.appendChild(el("span", "vf-site-card-label", item.label));
      body.appendChild(el("h3", "", item.title || ""));
      if (item.body) body.appendChild(el("p", "", item.body));
      if (item.value || item.meta) {
        var foot = el("div", "vf-site-card-foot");
        if (item.value) foot.appendChild(el("strong", "", item.value));
        if (item.meta) foot.appendChild(el("small", "", item.meta));
        body.appendChild(foot);
      }
      card.appendChild(body);
      grid.appendChild(card);
    });
    return grid;
  }
  function renderGallery(section) {
    var grid = el("div", "vf-site-gallery");
    (section.items || []).forEach(function (item, index) {
      var figure = el("figure", "vf-site-gallery-item vf-reveal" + (index % 5 === 0 ? " is-wide" : ""));
      var visual = image(item.imageUrl, item.imageAlt || item.title, "vf-site-gallery-image", 900);
      if (visual) figure.appendChild(visual);
      else figure.classList.add("no-image");
      if (item.title || item.body) {
        var caption = el("figcaption");
        if (item.title) caption.appendChild(el("strong", "", item.title));
        if (item.body) caption.appendChild(el("span", "", item.body));
        figure.appendChild(caption);
      }
      grid.appendChild(figure);
    });
    return grid;
  }
  function renderSteps(section) {
    var list = el("ol", "vf-site-steps");
    (section.items || []).forEach(function (item, index) {
      var li = el("li", "vf-reveal");
      var n = el("span", "vf-site-step-number");
      if (item.icon) n.appendChild(icon(item.icon)); else n.textContent = String(index + 1);
      li.appendChild(n);
      var copy = el("div", "vf-site-step-copy");
      if (item.label || item.meta) copy.appendChild(el("span", "vf-site-step-label", item.label || item.meta));
      copy.appendChild(el("h3", "", item.title));
      if (item.body) copy.appendChild(el("p", "", item.body));
      li.appendChild(copy);
      list.appendChild(li);
    });
    return list;
  }
  function renderStats(section) {
    var stats = el("div", "vf-site-stats");
    (section.items || []).forEach(function (item) {
      var card = el("div", "vf-site-stat vf-reveal");
      card.appendChild(el("strong", "", item.value || item.title));
      card.appendChild(el("span", "", item.value ? item.title : item.body));
      stats.appendChild(card);
    });
    return stats;
  }
  function renderFaq(section) {
    var list = el("div", "vf-site-faq");
    (section.items || []).forEach(function (item, index) {
      var details = el("details", "vf-site-faq-item");
      if (index === 0) details.open = true;
      var summary = el("summary");
      summary.appendChild(el("span", "", item.title));
      summary.appendChild(el("i", "vf-site-faq-mark"));
      details.appendChild(summary);
      details.appendChild(el("p", "", item.body));
      list.appendChild(details);
    });
    return list;
  }
  function renderPricing(section) {
    var items = section.items || [];
    var grid = el("div", "vf-site-pricing cols-" + Math.min(3, Math.max(1, items.length)));
    items.forEach(function (item, index) {
      var featured = items.length >= 3 && index === 1;
      var card = el("article", "vf-site-price-card vf-reveal" + (featured ? " is-featured" : ""));
      if (item.label) card.appendChild(el("span", "vf-site-card-label", item.label));
      card.appendChild(el("h3", "", item.title));
      if (item.value) card.appendChild(el("div", "vf-site-price", item.value));
      if (item.meta) card.appendChild(el("small", "vf-site-price-meta", item.meta));
      if (item.body) {
        var lines = item.body.split(/\s*[;•]\s*|\.\s+(?=[A-Z])/).filter(Boolean);
        if (lines.length > 1) {
          var ul = el("ul");
          lines.forEach(function (line) { var li = el("li"); li.appendChild(icon("check")); li.appendChild(el("span", "", line.replace(/\.$/, ""))); ul.appendChild(li); });
          card.appendChild(ul);
        } else card.appendChild(el("p", "", item.body));
      }
      grid.appendChild(card);
    });
    return grid;
  }
  function renderMenu(section) {
    var list = el("div", "vf-site-menu");
    (section.items || []).forEach(function (item) {
      var row = el("div", "vf-site-menu-item vf-reveal");
      var top = el("div", "vf-site-menu-top");
      top.appendChild(el("h3", "", item.title));
      top.appendChild(el("i", "vf-site-menu-dots"));
      if (item.value) top.appendChild(el("strong", "", item.value));
      row.appendChild(top);
      if (item.body) row.appendChild(el("p", "", item.body));
      if (item.label || item.meta) row.appendChild(el("small", "", [item.label, item.meta].filter(Boolean).join(" · ")));
      list.appendChild(row);
    });
    return list;
  }
  function renderQuotes(section) {
    var wrap = el("div", "vf-site-quotes");
    var quotes = (section.items || []).slice();
    if (section.quote) quotes.unshift({ body: section.quote, label: section.author });
    quotes.forEach(function (item) {
      var card = el("figure", "vf-site-quote vf-reveal");
      card.appendChild(el("blockquote", "", item.body || item.title));
      var who = [item.label || (item.body ? item.title : ""), item.meta].filter(Boolean).join(" · ");
      if (who) card.appendChild(el("figcaption", "", who));
      wrap.appendChild(card);
    });
    return wrap;
  }
  function renderLogos(section) {
    var row = el("div", "vf-site-logos");
    (section.items || []).forEach(function (item) { row.appendChild(el("span", "", item.title)); });
    return row;
  }
  function contactEntries(contact) {
    var c = contact || {};
    var list = [];
    if (c.phone) list.push({ icon: "phone", label: "Call us", value: c.phone, href: "tel:" + digits(c.phone) });
    if (c.whatsapp) list.push({ icon: "whatsapp", label: "WhatsApp", value: c.whatsapp, href: waLink(c.whatsapp), external: true });
    if (c.email) list.push({ icon: "mail", label: "Email", value: c.email, href: "mailto:" + c.email });
    if (c.address) list.push({ icon: "map", label: "Visit", value: c.address });
    if (c.hours) list.push({ icon: "clock", label: "Opening hours", value: c.hours });
    return list;
  }
  function socials(contact) {
    var c = contact || {};
    return Object.keys(SOCIAL_LABELS).filter(function (k) { return safeHref(c[k]); }).map(function (k) { return { key: k, label: SOCIAL_LABELS[k], href: c[k] }; });
  }
  function renderContact(section, site, linker, options) {
    var grid = el("div", "vf-site-contact-grid");
    var copy = heading(section);
    addButtons(copy, section, linker, options);
    var list = (section.items || []).filter(function (i) { return i.title || i.body; });
    if (list.length) {
      var notes = el("ul", "vf-site-checks");
      list.forEach(function (item) { var li = el("li"); li.appendChild(icon(item.icon || "check")); li.appendChild(el("span", "", [item.title, item.body].filter(Boolean).join(" — "))); notes.appendChild(li); });
      copy.appendChild(notes);
    }
    grid.appendChild(copy);
    var cards = el("div", "vf-site-contact-cards");
    var entries = contactEntries(site.contact);
    entries.forEach(function (entry) {
      var card = el(entry.href ? "a" : "div", "vf-site-contact-card vf-reveal");
      if (entry.href) { card.href = entry.href; if (entry.external) { card.target = "_blank"; card.rel = "noopener noreferrer"; } }
      var badge = el("span", "vf-site-contact-icon"); badge.appendChild(icon(entry.icon)); card.appendChild(badge);
      var text = el("span", "vf-site-contact-text");
      text.appendChild(el("small", "", entry.label));
      text.appendChild(el("strong", "", entry.value));
      card.appendChild(text);
      cards.appendChild(card);
    });
    var social = socials(site.contact);
    if (social.length) {
      var row = el("div", "vf-site-social");
      social.forEach(function (s) { var a = el("a", "", s.label); a.href = s.href; a.target = "_blank"; a.rel = "noopener noreferrer"; row.appendChild(a); });
      cards.appendChild(row);
    }
    if (!entries.length && !social.length) {
      var empty = el("div", "vf-site-contact-card is-empty");
      var b = el("span", "vf-site-contact-icon"); b.appendChild(icon("chat")); empty.appendChild(b);
      var t = el("span", "vf-site-contact-text"); t.appendChild(el("strong", "", "We'd love to hear from you")); empty.appendChild(t);
      cards.appendChild(empty);
    }
    grid.appendChild(cards);
    return grid;
  }

  // ===================== Store, forms, tracking and calculators =====================
  var CURRENCY_SYMBOLS = { NGN: "₦", USD: "$", GHS: "GH₵", KES: "KSh", ZAR: "R", GBP: "£", EUR: "€", CAD: "CA$", XOF: "CFA", UGX: "USh", TZS: "TSh", RWF: "RF", INR: "₹", AED: "AED " };
  function money(minor, currency) {
    var major = Number(minor || 0) / 100;
    var digits = Math.round(major) === major ? 0 : 2;
    return (CURRENCY_SYMBOLS[currency] || "") + major.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: 2 });
  }
  function storeOf(site) { return site.store || { currency: "NGN", products: [], ordering: { cart: true }, checkout: { payOnDelivery: true } }; }
  function categoriesOf(store) {
    var seen = {}, list = [];
    (store.products || []).forEach(function (p) { var k = String(p.category || "").toLowerCase(); if (k && !seen[k]) { seen[k] = 1; list.push(p.category); } });
    return list;
  }
  function shopPageIndex(site) {
    for (var i = 0; i < site.pages.length; i++) if ((site.pages[i].sections || []).some(function (s) { return s.type === "shop"; })) return i;
    return -1;
  }
  function toast(text) {
    var old = document.querySelector(".vf-site-toast"); if (old) old.remove();
    var t = el("div", "vf-site-toast", text); t.setAttribute("role", "status");
    document.body.appendChild(t);
    setTimeout(function () { t.classList.add("is-out"); setTimeout(function () { t.remove(); }, 400); }, 2600);
  }
  function apiPost(body) {
    return fetch("/api/site-public", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok || !d.ok) throw new Error(d.error || "Something went wrong. Please try again."); return d; }); });
  }

  // The cart lives in this browser only (per website).
  function Cart(key) {
    this.key = "vf-cart-" + key;
    try { this.lines = JSON.parse(localStorage.getItem(this.key) || "[]"); } catch (_) { this.lines = []; }
    if (!Array.isArray(this.lines)) this.lines = [];
    this.listeners = [];
  }
  Cart.prototype.save = function () { try { localStorage.setItem(this.key, JSON.stringify(this.lines)); } catch (_) {} this.listeners.forEach(function (fn) { fn(); }); };
  Cart.prototype.lineKey = function (id, options) { return id + "|" + JSON.stringify(options || {}); };
  Cart.prototype.add = function (id, qty, options) {
    var k = this.lineKey(id, options), line = this.lines.filter(function (l) { return l.key === k; })[0];
    if (line) line.qty = Math.min(999, line.qty + qty); else this.lines.push({ key: k, productId: id, qty: qty, options: options || {} });
    this.save();
  };
  Cart.prototype.set = function (k, qty) { this.lines = this.lines.map(function (l) { if (l.key === k) l.qty = qty; return l; }).filter(function (l) { return l.qty > 0; }); this.save(); };
  Cart.prototype.clear = function () { this.lines = []; this.save(); };
  Cart.prototype.count = function () { return this.lines.reduce(function (n, l) { return n + l.qty; }, 0); };
  Cart.prototype.priced = function (store) {
    var byId = {}; (store.products || []).forEach(function (p) { byId[p.id] = p; });
    var lines = this.lines.filter(function (l) { return byId[l.productId]; }).map(function (l) { var p = byId[l.productId]; return { line: l, product: p, total: p.price * l.qty }; });
    var subtotal = lines.reduce(function (n, x) { return n + x.total; }, 0);
    return { lines: lines, subtotal: subtotal };
  }

  function deliveryFor(store, subtotal, pickup) {
    var c = store.checkout || {};
    if (pickup) return 0;
    if (c.freeDeliveryOver && subtotal >= c.freeDeliveryOver) return 0;
    return c.deliveryFee || 0;
  }
  function orderMessage(site, store, priced, extra) {
    var lines = ["Hello " + site.siteName + ", I'd like to order:"];
    priced.lines.forEach(function (x) {
      var opts = Object.keys(x.line.options || {}).map(function (k) { return k + ": " + x.line.options[k]; }).join(", ");
      lines.push("• " + x.line.qty + " × " + x.product.name + (opts ? " (" + opts + ")" : "") + " — " + money(x.total, store.currency));
    });
    lines.push("Total: " + money(priced.subtotal, store.currency) + (store.checkout && store.checkout.deliveryFee ? " + delivery" : ""));
    if (extra) lines.push(extra);
    return lines.join("\n");
  }

  function productImage(p, cls, width) {
    var first = (p.images || [])[0];
    var visual = first ? image(first, p.name, cls, width) : null;
    if (visual) return visual;
    var ph = el("div", cls + " is-placeholder");
    ph.appendChild(el("span", "", String(p.name || "?").charAt(0).toUpperCase()));
    return ph;
  }
  function productCard(p, ctx) {
    var store = storeOf(ctx.site);
    var card = el("article", "vf-shop-card vf-reveal");
    var open = el("button", "vf-shop-card-open");
    open.type = "button"; open.setAttribute("aria-label", "View " + p.name);
    open.appendChild(productImage(p, "vf-shop-card-image", 700));
    var badges = el("div", "vf-shop-badges");
    if (p.badge) badges.appendChild(el("span", "vf-shop-badge", p.badge));
    if (p.compareAt > p.price) badges.appendChild(el("span", "vf-shop-badge is-sale", "-" + Math.round((1 - p.price / p.compareAt) * 100) + "%"));
    if (p.stock === 0) badges.appendChild(el("span", "vf-shop-badge is-out", "Sold out"));
    if (ctx.options.preview && p.sample) badges.appendChild(el("span", "vf-shop-badge is-sample", "Sample"));
    if (badges.childNodes.length) open.appendChild(badges);
    open.addEventListener("click", function () { openProduct(p, ctx); });
    card.appendChild(open);
    var body = el("div", "vf-shop-card-body");
    if (p.category) body.appendChild(el("small", "vf-shop-card-cat", p.category));
    body.appendChild(el("h3", "", p.name));
    var price = el("div", "vf-shop-price");
    price.appendChild(el("strong", "", money(p.price, store.currency)));
    if (p.compareAt > p.price) price.appendChild(el("s", "", money(p.compareAt, store.currency)));
    body.appendChild(price);
    var add = el("button", "vf-shop-add");
    add.type = "button";
    add.disabled = p.stock === 0;
    add.appendChild(icon(p.options && p.options.length ? "arrow" : "bag"));
    add.appendChild(el("span", "", p.stock === 0 ? "Sold out" : p.options && p.options.length ? "Choose options" : primaryOrderLabel(store)));
    add.addEventListener("click", function () {
      if (p.options && p.options.length) openProduct(p, ctx);
      else quickOrder(p, 1, {}, ctx);
    });
    body.appendChild(add);
    card.appendChild(body);
    return card;
  }
  function primaryOrderLabel(store) {
    var o = store.ordering || {};
    return o.cart ? "Add to cart" : o.whatsapp ? "Order on WhatsApp" : o.telegram ? "Order on Telegram" : "Add to cart";
  }
  function quickOrder(p, qty, options, ctx) {
    var store = storeOf(ctx.site), o = store.ordering || {};
    if (o.cart) { ctx.cart.add(p.id, qty, options); toast("Added to cart"); openCart(ctx); return; }
    var single = { lines: [{ line: { qty: qty, options: options }, product: p, total: p.price * qty }], subtotal: p.price * qty };
    if (o.whatsapp) return chatOrder("whatsapp", single, ctx);
    if (o.telegram) return chatOrder("telegram", single, ctx);
  }
  function chatOrder(channel, priced, ctx) {
    var store = storeOf(ctx.site), o = store.ordering || {};
    var text = orderMessage(ctx.site, store, priced);
    if (ctx.options.preview) { toast("Preview: this opens " + (channel === "whatsapp" ? "WhatsApp" : "Telegram") + " with the order on your live site."); return; }
    if (channel === "whatsapp") {
      window.open("https://wa.me/" + digits(o.whatsappNumber).replace(/^\+/, "") + "?text=" + encodeURIComponent(text), "_blank", "noopener");
    } else {
      try { navigator.clipboard.writeText(text); toast("Order copied — paste it in the Telegram chat"); } catch (_) {}
      window.open("https://t.me/" + encodeURIComponent(o.telegramUsername), "_blank", "noopener");
    }
  }

  function modal(className, labelText) {
    var wrap = el("div", "vf-site-modal " + className);
    wrap.setAttribute("role", "dialog"); wrap.setAttribute("aria-modal", "true"); wrap.setAttribute("aria-label", labelText);
    var backdrop = el("div", "vf-site-modal-backdrop");
    var panel = el("div", "vf-site-modal-panel");
    var close = el("button", "vf-site-modal-close"); close.type = "button"; close.setAttribute("aria-label", "Close"); close.appendChild(icon("close"));
    function shut() { wrap.classList.remove("is-open"); setTimeout(function () { wrap.remove(); }, 250); document.removeEventListener("keydown", onKey); }
    function onKey(e) { if (e.key === "Escape") shut(); }
    backdrop.addEventListener("click", shut); close.addEventListener("click", shut);
    document.addEventListener("keydown", onKey);
    panel.appendChild(close);
    wrap.appendChild(backdrop); wrap.appendChild(panel);
    return { wrap: wrap, panel: panel, close: shut, mount: function (root) { root.appendChild(wrap); requestAnimationFrame(function () { wrap.classList.add("is-open"); }); } };
  }
  function openProduct(p, ctx) {
    var store = storeOf(ctx.site), o = store.ordering || {};
    var m = modal("vf-product-modal", p.name);
    var grid = el("div", "vf-product");
    var gallery = el("div", "vf-product-gallery");
    var main = el("div", "vf-product-main");
    main.appendChild(productImage(p, "vf-product-image", 1200));
    gallery.appendChild(main);
    if ((p.images || []).length > 1) {
      var thumbs = el("div", "vf-product-thumbs");
      p.images.forEach(function (src) {
        var b = el("button", "vf-product-thumb"); b.type = "button";
        var v = image(src, p.name, "vf-product-thumb-image", 300); if (v) b.appendChild(v);
        b.addEventListener("click", function () { main.replaceChildren(image(src, p.name, "vf-product-image", 1200) || el("div")); });
        thumbs.appendChild(b);
      });
      gallery.appendChild(thumbs);
    }
    grid.appendChild(gallery);
    var info = el("div", "vf-product-info");
    if (p.category) info.appendChild(el("small", "vf-shop-card-cat", p.category));
    info.appendChild(el("h2", "", p.name));
    var price = el("div", "vf-shop-price is-large");
    price.appendChild(el("strong", "", money(p.price, store.currency)));
    if (p.compareAt > p.price) price.appendChild(el("s", "", money(p.compareAt, store.currency)));
    info.appendChild(price);
    if (p.description) p.description.split(/\n+/).forEach(function (para) { info.appendChild(el("p", "vf-product-desc", para)); });
    var chosen = {};
    (p.options || []).forEach(function (opt) {
      var group = el("fieldset", "vf-product-option");
      group.appendChild(el("legend", "", opt.name));
      var row = el("div", "vf-chip-row");
      opt.values.forEach(function (v) {
        var chip = el("button", "vf-chip", v); chip.type = "button";
        chip.addEventListener("click", function () { chosen[opt.name] = v; row.querySelectorAll(".vf-chip").forEach(function (c) { c.classList.toggle("is-on", c === chip); c.setAttribute("aria-pressed", c === chip ? "true" : "false"); }); });
        row.appendChild(chip);
      });
      group.appendChild(row); info.appendChild(group);
    });
    var qtyRow = el("div", "vf-product-buy");
    var qty = 1;
    var stepper = el("div", "vf-qty");
    var minus = el("button", ""); minus.type = "button"; minus.setAttribute("aria-label", "Less"); minus.appendChild(icon("minus"));
    var count = el("span", "", "1");
    var plus = el("button", ""); plus.type = "button"; plus.setAttribute("aria-label", "More"); plus.appendChild(icon("plus"));
    minus.addEventListener("click", function () { qty = Math.max(1, qty - 1); count.textContent = qty; });
    plus.addEventListener("click", function () { qty = Math.min(p.stock === null || p.stock === undefined ? 999 : Math.max(1, p.stock), qty + 1); count.textContent = qty; });
    stepper.appendChild(minus); stepper.appendChild(count); stepper.appendChild(plus);
    qtyRow.appendChild(stepper);
    function ready() {
      var missing = (p.options || []).filter(function (opt) { return !chosen[opt.name]; })[0];
      if (missing) { toast("Choose a " + missing.name.toLowerCase()); return false; }
      return true;
    }
    if (p.stock === 0) qtyRow.appendChild(el("button", "vf-site-button is-disabled", "Sold out"));
    else {
      if (o.cart) {
        var add = el("button", "vf-site-button"); add.type = "button"; add.appendChild(icon("bag")); add.appendChild(el("span", "", "Add to cart"));
        add.addEventListener("click", function () { if (!ready()) return; ctx.cart.add(p.id, qty, chosen); m.close(); toast("Added to cart"); openCart(ctx); });
        qtyRow.appendChild(add);
      }
      ["whatsapp", "telegram"].forEach(function (ch) {
        if (!o[ch]) return;
        var b = el("button", "vf-site-button " + (o.cart ? "secondary " : "") + "is-" + ch); b.type = "button";
        b.appendChild(icon(ch)); b.appendChild(el("span", "", "Order on " + (ch === "whatsapp" ? "WhatsApp" : "Telegram")));
        b.addEventListener("click", function () { if (!ready()) return; chatOrder(ch, { lines: [{ line: { qty: qty, options: chosen }, product: p, total: p.price * qty }], subtotal: p.price * qty }, ctx); });
        qtyRow.appendChild(b);
      });
    }
    info.appendChild(qtyRow);
    if (p.stock !== null && p.stock !== undefined && p.stock > 0 && p.stock <= 5) info.appendChild(el("p", "vf-product-stock", "Only " + p.stock + " left"));
    grid.appendChild(info);
    m.panel.appendChild(grid);
    m.mount(document.body);
  }

  function openCart(ctx, view) {
    var store = storeOf(ctx.site), o = store.ordering || {}, c = store.checkout || {};
    var existing = document.querySelector(".vf-cart-drawer"); if (existing) existing.remove();
    var m = modal("vf-cart-drawer", "Your cart");
    function draw(state) {
      var keep = m.panel.querySelector(".vf-site-modal-close");
      m.panel.replaceChildren(keep);
      var priced = ctx.cart.priced(store);
      if (state && state.done) {
        var done = el("div", "vf-cart-done");
        var tick = el("span", "vf-cart-done-tick"); tick.appendChild(icon("check")); done.appendChild(tick);
        done.appendChild(el("h2", "", "Order received"));
        done.appendChild(el("p", "", "Your order number is #" + state.done.orderNumber + ". " + ctx.site.siteName + " will contact you to confirm."));
        var pay = el("div", "vf-cart-pay");
        if (state.done.paymentMethod === "bank_transfer") {
          pay.appendChild(el("strong", "", "Pay by bank transfer"));
          pay.appendChild(el("span", "", c.bankName + " · " + c.accountName));
          pay.appendChild(el("b", "vf-cart-account", c.accountNumber));
          pay.appendChild(el("small", "", "Amount: " + money(state.done.total, store.currency) + " · Reference: " + state.done.orderNumber));
        } else if (state.done.paymentMethod === "payment_link") {
          var a = el("a", "vf-site-button", c.paymentLinkLabel || "Pay now"); a.href = c.paymentLink; a.target = "_blank"; a.rel = "noopener noreferrer";
          pay.appendChild(el("span", "", "Amount to pay: " + money(state.done.total, store.currency))); pay.appendChild(a);
        } else pay.appendChild(el("span", "", state.done.paymentMethod === "pickup" ? "Pay when you collect your order." : "Pay when your order is delivered."));
        done.appendChild(pay);
        m.panel.appendChild(done);
        return;
      }
      m.panel.appendChild(el("h2", "vf-cart-title", state && state.checkout ? "Checkout" : "Your cart"));
      if (!priced.lines.length) {
        var empty = el("div", "vf-cart-empty"); empty.appendChild(icon("bag")); empty.appendChild(el("p", "", "Your cart is empty."));
        m.panel.appendChild(empty); return;
      }
      var list = el("div", "vf-cart-lines");
      priced.lines.forEach(function (x) {
        var row = el("div", "vf-cart-line");
        row.appendChild(productImage(x.product, "vf-cart-thumb", 200));
        var info = el("div", "vf-cart-line-info");
        info.appendChild(el("strong", "", x.product.name));
        var opts = Object.keys(x.line.options || {}).map(function (k) { return k + ": " + x.line.options[k]; }).join(" · ");
        if (opts) info.appendChild(el("small", "", opts));
        info.appendChild(el("span", "", money(x.total, store.currency)));
        row.appendChild(info);
        if (!(state && state.checkout)) {
          var st = el("div", "vf-qty is-small");
          var mi = el("button", ""); mi.type = "button"; mi.setAttribute("aria-label", "Less"); mi.appendChild(icon(x.line.qty === 1 ? "trash" : "minus"));
          var n = el("span", "", String(x.line.qty));
          var pl = el("button", ""); pl.type = "button"; pl.setAttribute("aria-label", "More"); pl.appendChild(icon("plus"));
          mi.addEventListener("click", function () { ctx.cart.set(x.line.key, x.line.qty - 1); draw(); });
          pl.addEventListener("click", function () { ctx.cart.set(x.line.key, x.line.qty + 1); draw(); });
          st.appendChild(mi); st.appendChild(n); st.appendChild(pl); row.appendChild(st);
        } else row.appendChild(el("small", "vf-cart-qty", "× " + x.line.qty));
        list.appendChild(row);
      });
      m.panel.appendChild(list);
      var pickupWanted = state && state.pickup;
      var delivery = deliveryFor(store, priced.subtotal, pickupWanted);
      var totals = el("div", "vf-cart-totals");
      var line = function (label, value, strong) { var r = el("div", strong ? "is-total" : ""); r.appendChild(el("span", "", label)); r.appendChild(el("b", "", value)); totals.appendChild(r); };
      line("Subtotal", money(priced.subtotal, store.currency));
      if (delivery) line("Delivery", money(delivery, store.currency));
      else if (c.deliveryFee && !pickupWanted) line("Delivery", "Free");
      line("Total", money(priced.subtotal + delivery, store.currency), true);
      m.panel.appendChild(totals);
      if (c.freeDeliveryOver && priced.subtotal < c.freeDeliveryOver && !pickupWanted) m.panel.appendChild(el("p", "vf-cart-hint", "Add " + money(c.freeDeliveryOver - priced.subtotal, store.currency) + " more for free delivery."));
      if (!(state && state.checkout)) {
        var actions = el("div", "vf-cart-actions");
        if (o.cart) { var go = el("button", "vf-site-button", "Checkout"); go.type = "button"; go.addEventListener("click", function () { draw({ checkout: true }); }); actions.appendChild(go); }
        ["whatsapp", "telegram"].forEach(function (ch) {
          if (!o[ch]) return;
          var b = el("button", "vf-site-button secondary is-" + ch); b.type = "button";
          b.appendChild(icon(ch)); b.appendChild(el("span", "", "Order on " + (ch === "whatsapp" ? "WhatsApp" : "Telegram")));
          b.addEventListener("click", function () { chatOrder(ch, priced, ctx); });
          actions.appendChild(b);
        });
        m.panel.appendChild(actions);
        return;
      }
      // Checkout form
      var form = el("form", "vf-checkout");
      form.noValidate = true;
      var field = function (name, label, type, required, auto) {
        var l = el("label", "vf-field"); l.appendChild(el("span", "", label + (required ? "" : " (optional)")));
        var input = el(type === "textarea" ? "textarea" : "input"); if (type !== "textarea") input.type = type; input.name = name; input.required = !!required; if (auto) input.autocomplete = auto;
        if (type === "textarea") input.rows = 2;
        l.appendChild(input); form.appendChild(l); return input;
      };
      field("name", "Full name", "text", true, "name");
      field("phone", "Phone number", "tel", true, "tel");
      field("email", "Email (for your receipt)", "email", false, "email");
      if (c.pickup) {
        var pick = el("label", "vf-check"); var cb = el("input"); cb.type = "checkbox"; cb.name = "pickup"; cb.checked = !!pickupWanted;
        cb.addEventListener("change", function () { draw({ checkout: true, pickup: cb.checked }); });
        pick.appendChild(cb); pick.appendChild(el("span", "", "I'll pick up my order" + (c.pickupAddress ? " at " + c.pickupAddress : ""))); form.appendChild(pick);
      }
      if (!pickupWanted) field("address", "Delivery address", "textarea", true, "street-address");
      field("note", "Note for the store", "text", false);
      var methods = [];
      if (pickupWanted) methods.push(["pickup", "Pay at pickup", ""]);
      if (c.payOnDelivery && !pickupWanted) methods.push(["pay_on_delivery", "Pay on delivery", "Cash or transfer when it arrives"]);
      if (c.bankTransfer) methods.push(["bank_transfer", "Bank transfer", c.bankName]);
      if (c.paymentLink) methods.push(["payment_link", c.paymentLinkLabel || "Pay online", "Card, bank or USSD"]);
      var payBox = el("fieldset", "vf-pay-methods"); payBox.appendChild(el("legend", "", "Payment"));
      methods.forEach(function (mm, i) {
        var l = el("label", "vf-pay-method"); var r = el("input"); r.type = "radio"; r.name = "payment"; r.value = mm[0]; r.checked = i === 0;
        var t = el("span"); t.appendChild(el("b", "", mm[1])); if (mm[2]) t.appendChild(el("small", "", mm[2]));
        l.appendChild(r); l.appendChild(t); payBox.appendChild(l);
      });
      form.appendChild(payBox);
      var trap = el("input"); trap.type = "text"; trap.name = "website"; trap.tabIndex = -1; trap.autocomplete = "off"; trap.className = "vf-hp"; trap.setAttribute("aria-hidden", "true"); form.appendChild(trap);
      if (c.note) form.appendChild(el("p", "vf-cart-hint", c.note));
      var error = el("p", "vf-form-error"); error.setAttribute("role", "alert"); form.appendChild(error);
      var submit = el("button", "vf-site-button vf-checkout-submit", "Place order · " + money(priced.subtotal + delivery, store.currency)); submit.type = "submit";
      form.appendChild(submit);
      var back = el("button", "vf-link-button", "← Back to cart"); back.type = "button"; back.addEventListener("click", function () { draw(); }); form.appendChild(back);
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        if (ctx.options.preview) { error.textContent = "This is a preview. Orders work on your published website."; return; }
        var fd = new FormData(form);
        submit.disabled = true; submit.textContent = "Placing order…"; error.textContent = "";
        apiPost({ action: "order", site: ctx.options.siteSlug || "", channel: "website", website: fd.get("website") || "",
          items: priced.lines.map(function (x) { return { productId: x.product.id, qty: x.line.qty, options: x.line.options }; }),
          customer: { name: fd.get("name"), phone: fd.get("phone"), email: fd.get("email"), address: fd.get("address") || "", note: fd.get("note") },
          pickup: !!pickupWanted, payment: fd.get("payment") })
          .then(function (d) { ctx.cart.clear(); draw({ done: d }); })
          .catch(function (err) { error.textContent = err.message; submit.disabled = false; submit.textContent = "Place order"; });
      });
      m.panel.appendChild(form);
    }
    draw(view);
    m.mount(document.body);
  }

  function renderShop(section, ctx, featuredOnly) {
    var store = storeOf(ctx.site);
    var wrap = el("div", "vf-shop");
    var all = (store.products || []).slice();
    if (featuredOnly) {
      var featured = all.filter(function (p) { return p.featured; });
      all = (featured.length ? featured : all).slice(0, section.limit || 8);
    } else if (section.category) all = all.filter(function (p) { return String(p.category).toLowerCase() === section.category.toLowerCase(); });
    if (!all.length) {
      wrap.appendChild(el("p", "vf-shop-empty", ctx.options.preview ? "Add products in the Store tab and they appear here." : "New products are coming soon."));
      return wrap;
    }
    var state = { q: "", cat: "", sort: "featured", shown: 24 };
    try { var fromUrl = new URLSearchParams(location.search).get("c"); if (fromUrl && !featuredOnly) state.cat = fromUrl; } catch (_) {}
    var grid = el("div", "vf-shop-grid");
    var more = el("button", "vf-site-button secondary vf-shop-more", "Show more"); more.type = "button";
    function draw() {
      var list = all.filter(function (p) {
        return (!state.cat || String(p.category).toLowerCase() === state.cat.toLowerCase()) &&
          (!state.q || (p.name + " " + p.category + " " + p.description).toLowerCase().indexOf(state.q) >= 0);
      });
      if (state.sort === "low") list.sort(function (a, b) { return a.price - b.price; });
      if (state.sort === "high") list.sort(function (a, b) { return b.price - a.price; });
      if (state.sort === "featured") list.sort(function (a, b) { return (b.featured ? 1 : 0) - (a.featured ? 1 : 0); });
      grid.replaceChildren();
      list.slice(0, state.shown).forEach(function (p) { grid.appendChild(productCard(p, ctx)); });
      if (!list.length) grid.appendChild(el("p", "vf-shop-empty", "No products match your search."));
      more.hidden = list.length <= state.shown;
      grid.querySelectorAll(".vf-reveal").forEach(function (n) { n.classList.add("is-in"); });
    }
    if (!featuredOnly) {
      var bar = el("div", "vf-shop-bar");
      var search = el("label", "vf-shop-search"); search.appendChild(icon("search"));
      var input = el("input"); input.type = "search"; input.placeholder = "Search products"; input.setAttribute("aria-label", "Search products");
      input.addEventListener("input", function () { state.q = input.value.trim().toLowerCase(); state.shown = 24; draw(); });
      search.appendChild(input); bar.appendChild(search);
      var sort = el("select", "vf-shop-sort"); sort.setAttribute("aria-label", "Sort products");
      [["featured", "Featured"], ["low", "Price: low to high"], ["high", "Price: high to low"]].forEach(function (o) { var op = el("option", "", o[1]); op.value = o[0]; sort.appendChild(op); });
      sort.addEventListener("change", function () { state.sort = sort.value; draw(); });
      bar.appendChild(sort);
      wrap.appendChild(bar);
      var cats = categoriesOf(store);
      if (cats.length > 1) {
        var chips = el("div", "vf-chip-row vf-shop-cats");
        [""].concat(cats).forEach(function (cname) {
          var chip = el("button", "vf-chip" + (state.cat.toLowerCase() === cname.toLowerCase() ? " is-on" : ""), cname || "All"); chip.type = "button";
          chip.addEventListener("click", function () { state.cat = cname; state.shown = 24; chips.querySelectorAll(".vf-chip").forEach(function (c) { c.classList.toggle("is-on", c === chip); }); draw(); });
          chips.appendChild(chip);
        });
        wrap.appendChild(chips);
      }
    }
    wrap.appendChild(grid);
    more.addEventListener("click", function () { state.shown += 24; draw(); });
    wrap.appendChild(more);
    draw();
    return wrap;
  }
  function renderCategories(section, ctx) {
    var store = storeOf(ctx.site);
    var cats = categoriesOf(store);
    var grid = el("div", "vf-cat-grid");
    var shopIndex = shopPageIndex(ctx.site);
    cats.slice(0, 8).forEach(function (cname, i) {
      var first = (store.products || []).filter(function (p) { return p.category === cname && (p.images || []).length; })[0];
      var tile = el("a", "vf-cat-tile vf-reveal" + (i === 0 && cats.length > 2 ? " is-wide" : ""));
      var href = shopIndex >= 0 ? ctx.linker.pageUrl(shopIndex) : "#";
      tile.href = shopIndex >= 0 && href.indexOf("?") < 0 ? href + "?c=" + encodeURIComponent(cname) : href;
      if (ctx.options.preview) tile.addEventListener("click", function (e) { e.preventDefault(); if (shopIndex >= 0 && ctx.options.onPageChange) ctx.options.onPageChange(shopIndex); });
      if (first) { var v = image(first.images[0], cname, "vf-cat-image", 900); if (v) tile.appendChild(v); }
      var label = el("span", "vf-cat-label"); label.appendChild(el("strong", "", cname));
      var n = (store.products || []).filter(function (p) { return p.category === cname; }).length;
      label.appendChild(el("small", "", n + (n === 1 ? " product" : " products")));
      tile.appendChild(label);
      grid.appendChild(tile);
    });
    if (!cats.length) grid.appendChild(el("p", "vf-shop-empty", ctx.options.preview ? "Give your products categories and they appear here." : ""));
    return grid;
  }

  // Same defaults as the server (lib/site-commerce.js defaultFields).
  function defaultFields(kind) {
    var name = { id: "name", label: "Full name", type: "text", required: true }, phone = { id: "phone", label: "Phone number", type: "tel", required: true }, email = { id: "email", label: "Email", type: "email", required: false };
    if (kind === "newsletter") return [{ id: "email", label: "Email", type: "email", required: true }];
    if (kind === "booking" || kind === "reservation") return [name, phone, email, { id: "date", label: "Preferred date", type: "date", required: true }, { id: "time", label: "Preferred time", type: "time", required: false }].concat(kind === "reservation" ? [{ id: "guests", label: "Number of guests", type: "number", required: true }] : []).concat([{ id: "message", label: "Anything we should know?", type: "textarea", required: false }]);
    if (kind === "quote") return [name, phone, email, { id: "details", label: "What do you need?", type: "textarea", required: true }];
    if (kind === "application") return [name, phone, email, { id: "details", label: "Tell us about yourself", type: "textarea", required: true }];
    return [name, phone, email, { id: "message", label: "Message", type: "textarea", required: true }];
  }
  function renderForm(section, ctx) {
    var form = el("form", "vf-site-form vf-reveal");
    form.noValidate = true;
    var grid = el("div", "vf-form-grid");
    var fields = section.fields && section.fields.length ? section.fields : defaultFields(section.formKind);
    section = Object.assign({}, section, { fields: fields });
    fields.forEach(function (f) {
      var l = el("label", "vf-field" + (f.type === "textarea" || fields.length === 1 ? " is-wide" : ""));
      l.appendChild(el("span", "", f.label + (f.required ? " *" : "")));
      var input;
      if (f.type === "textarea") { input = el("textarea"); input.rows = 4; }
      else if (f.type === "select") { input = el("select"); var none = el("option", "", "Choose…"); none.value = ""; input.appendChild(none); (f.options || []).forEach(function (o) { var op = el("option", "", o); op.value = o; input.appendChild(op); }); }
      else { input = el("input"); input.type = f.type === "number" ? "number" : f.type; if (f.type === "date") { try { input.min = new Date().toISOString().slice(0, 10); } catch (_) {} } }
      input.name = f.id; input.required = !!f.required;
      if (f.type === "email") input.autocomplete = "email"; if (f.type === "tel") input.autocomplete = "tel"; if (f.id === "name") input.autocomplete = "name";
      l.appendChild(input); grid.appendChild(l);
    });
    form.appendChild(grid);
    var trap = el("input"); trap.type = "text"; trap.name = "website"; trap.tabIndex = -1; trap.autocomplete = "off"; trap.className = "vf-hp"; trap.setAttribute("aria-hidden", "true"); form.appendChild(trap);
    var error = el("p", "vf-form-error"); error.setAttribute("role", "alert");
    var submit = el("button", "vf-site-button", section.buttonLabel || section.submitLabel || "Send"); submit.type = "submit";
    submit.appendChild(icon("send", "vf-btn-icon"));
    form.appendChild(error); form.appendChild(submit);
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (ctx.options.preview) { error.textContent = "This is a preview. The form works on your published website."; return; }
      var data = {}; (section.fields || []).forEach(function (f) { data[f.id] = form.elements[f.id] ? form.elements[f.id].value : ""; });
      var missing = (section.fields || []).filter(function (f) { return f.required && !String(data[f.id] || "").trim(); })[0];
      if (missing) { error.textContent = "Please fill in “" + missing.label + "”."; return; }
      submit.disabled = true; error.textContent = "";
      apiPost({ action: "form", site: ctx.options.siteSlug || "", sectionId: section.id, data: data, website: trap.value })
        .then(function (d) {
          var ok = el("div", "vf-form-success"); var t = el("span", "vf-cart-done-tick"); t.appendChild(icon("check")); ok.appendChild(t);
          ok.appendChild(el("strong", "", "Sent!")); ok.appendChild(el("p", "", d.message || "Thank you — we'll be in touch."));
          form.replaceWith(ok);
        })
        .catch(function (err) { error.textContent = err.message; submit.disabled = false; });
    });
    return form;
  }

  var TRACK_STEPS = ["received", "in_transit", "arrived", "out_for_delivery", "delivered"];
  var TRACK_LABELS = { received: "Received", in_transit: "In transit", arrived: "Arrived", out_for_delivery: "Out for delivery", delivered: "Delivered", on_hold: "On hold", returned: "Returned" };
  function renderTracking(section, ctx) {
    var box = el("div", "vf-track vf-reveal");
    var form = el("form", "vf-track-form");
    var input = el("input"); input.type = "text"; input.placeholder = "Enter tracking number"; input.setAttribute("aria-label", "Tracking number"); input.autocapitalize = "characters";
    var btn = el("button", "vf-site-button"); btn.type = "submit"; btn.appendChild(icon("search")); btn.appendChild(el("span", "", "Track"));
    form.appendChild(input); form.appendChild(btn);
    var result = el("div", "vf-track-result"); result.setAttribute("aria-live", "polite");
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var number = input.value.trim().toUpperCase().replace(/\s+/g, "");
      if (!number) return;
      if (ctx.options.preview) { result.replaceChildren(el("p", "vf-form-error", "Preview: tracking works on your published website. Add shipments in the Shipments tab.")); return; }
      btn.disabled = true; result.replaceChildren(el("p", "vf-track-loading", "Looking up " + number + "…"));
      fetch("/api/site-public?action=track&site=" + encodeURIComponent(ctx.options.siteSlug || "") + "&number=" + encodeURIComponent(number), { headers: { Accept: "application/json" } })
        .then(function (r) { return r.json().then(function (d) { if (!r.ok || !d.ok) throw new Error(d.error || "Not found."); return d.shipment; }); })
        .then(function (s) {
          result.replaceChildren();
          var head = el("div", "vf-track-head");
          var left = el("div"); left.appendChild(el("small", "", "Tracking number")); left.appendChild(el("strong", "", s.trackingNumber));
          head.appendChild(left); head.appendChild(el("span", "vf-track-status is-" + s.status, s.statusLabel));
          result.appendChild(head);
          if (s.origin || s.destination) { var route = el("div", "vf-track-route"); route.appendChild(el("span", "", s.origin || "—")); route.appendChild(icon("arrow")); route.appendChild(el("span", "", s.destination || "—")); result.appendChild(route); }
          var bar = el("ol", "vf-track-steps");
          var at = TRACK_STEPS.indexOf(s.status);
          TRACK_STEPS.forEach(function (st, i) { var li = el("li", i <= at ? "is-done" : ""); li.appendChild(el("i")); li.appendChild(el("span", "", TRACK_LABELS[st])); bar.appendChild(li); });
          if (at >= 0) result.appendChild(bar);
          if (s.eta) result.appendChild(el("p", "vf-track-eta", "Estimated delivery: " + new Date(s.eta).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })));
          if ((s.events || []).length) {
            var tl = el("ul", "vf-track-events");
            s.events.forEach(function (ev) {
              var li = el("li"); li.appendChild(el("b", "", TRACK_LABELS[ev.status] || ev.status));
              li.appendChild(el("span", "", [ev.location, ev.note].filter(Boolean).join(" — ")));
              li.appendChild(el("small", "", new Date(ev.at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })));
              tl.appendChild(li);
            });
            result.appendChild(tl);
          }
        })
        .catch(function (err) { result.replaceChildren(el("p", "vf-form-error", err.message)); })
        .then(function () { btn.disabled = false; });
    });
    box.appendChild(form); box.appendChild(result);
    return box;
  }

  function renderCalculator(section, ctx) {
    var kind = section.calcKind || "loan";
    var cur = section.currency || storeOf(ctx.site).currency || "NGN";
    var box = el("div", "vf-calc vf-reveal");
    var inputs = el("div", "vf-calc-inputs");
    var out = el("div", "vf-calc-out");
    function num(label, value, step, suffix) {
      var l = el("label", "vf-field"); l.appendChild(el("span", "", label));
      var row = el("div", "vf-calc-input"); var i = el("input"); i.type = "number"; i.min = "0"; i.step = step || "any"; i.value = value; i.inputMode = "decimal";
      row.appendChild(i); if (suffix) row.appendChild(el("em", "", suffix)); l.appendChild(row); inputs.appendChild(l);
      i.addEventListener("input", calc); return i;
    }
    var rate = section.rate || (kind === "loan" ? 24 : 12);
    var a, r, t, x;
    if (kind === "loan") { a = num("Loan amount (" + cur + ")", 1000000, "1000"); r = num("Interest rate", rate, "0.1", "% a year"); t = num("Repayment period", 12, "1", "months"); }
    else { a = num("Starting amount (" + cur + ")", 100000, "1000"); x = num("Add every month (" + cur + ")", 50000, "1000"); r = num("Expected return", rate, "0.1", "% a year"); t = num("For", 5, "1", "years"); }
    function big(label, value) { var d = el("div", "vf-calc-figure"); d.appendChild(el("small", "", label)); d.appendChild(el("strong", "", value)); return d; }
    function calc() {
      var A = Math.max(0, Number(a.value) || 0), R = Math.max(0, Number(r.value) || 0) / 100, T = Math.max(0, Number(t.value) || 0);
      out.replaceChildren();
      if (kind === "loan") {
        var n = Math.max(1, Math.round(T)), mr = R / 12;
        var pay = mr ? A * mr / (1 - Math.pow(1 + mr, -n)) : A / n;
        out.appendChild(big("Monthly repayment", money(Math.round(pay * 100), cur)));
        out.appendChild(big("Total interest", money(Math.round((pay * n - A) * 100), cur)));
        out.appendChild(big("Total to repay", money(Math.round(pay * n * 100), cur)));
      } else {
        var X = Math.max(0, Number(x.value) || 0), months = Math.round(T * 12), m = R / 12, v = A;
        for (var k = 0; k < months; k++) v = v * (1 + m) + X;
        var put = A + X * months;
        out.appendChild(big("Estimated value", money(Math.round(v * 100), cur)));
        out.appendChild(big("You put in", money(Math.round(put * 100), cur)));
        out.appendChild(big("Estimated growth", money(Math.round((v - put) * 100), cur)));
      }
    }
    box.appendChild(inputs); box.appendChild(out);
    box.appendChild(el("p", "vf-calc-note", kind === "loan" ? "Estimate only — not an offer of credit. Your actual rate and repayments are confirmed after assessment." : "Illustration only. Investments can go down as well as up and returns are not guaranteed."));
    calc();
    return box;
  }
  function renderRates(section) {
    var table = el("div", "vf-rates vf-reveal");
    (section.items || []).forEach(function (item) {
      var row = el("div", "vf-rate");
      var left = el("div"); left.appendChild(el("strong", "", item.title)); if (item.body || item.meta) left.appendChild(el("small", "", item.body || item.meta));
      row.appendChild(left); row.appendChild(el("b", "", item.value || ""));
      table.appendChild(row);
    });
    return table;
  }
  function renderMap(section) {
    var q = section.mapQuery;
    var frame = el("div", "vf-map vf-reveal");
    if (!q) { frame.appendChild(el("p", "vf-shop-empty", "Add your address to show a map.")); return frame; }
    var iframe = el("iframe"); iframe.src = "https://www.google.com/maps?q=" + encodeURIComponent(q) + "&output=embed"; iframe.loading = "lazy"; iframe.title = "Map of " + q; iframe.referrerPolicy = "no-referrer-when-downgrade";
    frame.appendChild(iframe);
    var link = el("a", "vf-map-link", "Get directions"); link.href = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(q); link.target = "_blank"; link.rel = "noopener noreferrer";
    frame.appendChild(link);
    return frame;
  }
  function renderVideo(section) {
    var frame = el("div", "vf-video vf-reveal");
    if (!/^[A-Za-z0-9_-]{11}$/.test(String(section.videoId || ""))) { frame.appendChild(el("p", "vf-shop-empty", "Add a YouTube link to show a video.")); return frame; }
    var iframe = el("iframe"); iframe.src = "https://www.youtube-nocookie.com/embed/" + section.videoId; iframe.loading = "lazy"; iframe.title = section.heading || "Video";
    iframe.allow = "accelerometer; encrypted-media; gyroscope; picture-in-picture"; iframe.allowFullscreen = true;
    frame.appendChild(iframe); return frame;
  }
  function renderSplit(section, ctx) {
    var visual = image(section.imageUrl, section.imageAlt || section.heading, "vf-split-image", 1200);
    var grid = el("div", "vf-site-split vf-split" + (visual ? "" : " no-image"));
    var copy = heading(section); copy.classList.add("vf-reveal");
    if ((section.items || []).length) {
      var checks = el("ul", "vf-site-checks");
      section.items.forEach(function (item) { var li = el("li"); li.appendChild(icon(item.icon || "check")); var t = el("span"); t.appendChild(el("strong", "", item.title)); if (item.body) t.appendChild(el("span", "", " " + item.body)); li.appendChild(t); checks.appendChild(li); });
      copy.appendChild(checks);
    }
    addButtons(copy, section, ctx.linker, ctx.options);
    grid.appendChild(copy);
    if (visual) { var media = el("div", "vf-split-media vf-reveal"); media.appendChild(visual); grid.appendChild(media); }
    return grid;
  }
  var SPECIAL_TYPES = { shop: 1, featured: 1, categories: 1, form: 1, tracking: 1, calculator: 1, rates: 1, map: 1, video: 1, split: 1 };
  function renderSpecial(type, section, ctx) {
    if (type === "shop") return renderShop(section, ctx, false);
    if (type === "featured") return renderShop(section, ctx, true);
    if (type === "categories") return renderCategories(section, ctx);
    if (type === "form") return renderForm(section, ctx);
    if (type === "tracking") return renderTracking(section, ctx);
    if (type === "calculator") return renderCalculator(section, ctx);
    if (type === "rates") return renderRates(section);
    if (type === "map") return renderMap(section);
    if (type === "video") return renderVideo(section);
    return renderSplit(section, ctx);
  }
  // ==================================================================================

  function renderSection(section, index, site, linker, options) {
    var type = SECTION_TYPES.indexOf(section.type) >= 0 ? section.type : "features";
    var layout = section.layout || (section.type === "hero" && site.theme && site.theme.heroStyle && site.theme.heroStyle !== "auto" ? site.theme.heroStyle : "");
    var background = section.background || (type === "hero" ? "primary" : type === "cta" || type === "banner" ? "dark" : index % 2 ? "soft" : "plain");
    var block = el("section", "vf-site-section type-" + type + (layout ? " layout-" + layout : "") + " bg-" + background);
    block.id = String(section.id || type + "-" + index);
    block.setAttribute("data-section-id", section.id || "");
    var inner = el("div", "vf-site-container");
    block.appendChild(inner);

    if (type === "hero") {
      var heroImage = image(section.imageUrl, section.imageAlt || section.heading, "vf-site-hero-image", 1600);
      if (layout === "overlay" && heroImage) {
        block.classList.add("has-backdrop");
        heroImage.className = "vf-site-hero-backdrop";
        block.insertBefore(heroImage, inner);
      }
      var copy = el("div", "vf-site-hero-copy vf-reveal");
      if (section.eyebrow) copy.appendChild(el("span", "vf-site-eyebrow", section.eyebrow));
      copy.appendChild(el("h1", "vf-site-title", section.heading || site.siteName));
      if (section.body) copy.appendChild(el("p", "vf-site-lead", section.body));
      addButtons(copy, section, linker, options);
      var seen = {};
      var facts = contactEntries(site.contact).filter(function (f) { var key = digits(f.value) || f.value; if (seen[key]) return false; seen[key] = true; return true; }).slice(0, 2);
      if (facts.length) {
        var strip = el("div", "vf-site-hero-facts");
        facts.forEach(function (f) { var s = el(f.href ? "a" : "span"); if (f.href) { s.href = f.href; if (f.external) { s.target = "_blank"; s.rel = "noopener noreferrer"; } } s.appendChild(icon(f.icon)); s.appendChild(el("span", "", f.value)); strip.appendChild(s); });
        copy.appendChild(strip);
      }
      inner.appendChild(copy);
      if (layout !== "overlay" && heroImage) {
        var media = el("div", "vf-site-hero-media vf-reveal");
        media.appendChild(heroImage);
        media.appendChild(el("span", "vf-site-hero-accent"));
        inner.appendChild(media);
      } else if (!heroImage) block.classList.add("no-image");
      return block;
    }

    if (type === "cta" || type === "banner" || type === "newsletter") {
      var panel = el("div", "vf-site-panel vf-reveal");
      var panelImage = image(section.imageUrl, section.imageAlt || section.heading, "vf-site-panel-image", 1400);
      if (panelImage && type === "banner") { panel.classList.add("has-image"); panel.appendChild(panelImage); }
      var panelCopy = heading(section);
      addButtons(panelCopy, section, linker, options);
      panel.appendChild(panelCopy);
      inner.appendChild(panel);
      return block;
    }

    if (type === "contact") { inner.appendChild(renderContact(section, site, linker, options)); return block; }

    if (SPECIAL_TYPES[type]) {
      var ctx = options._ctx || { site: site, linker: linker, options: options, cart: new Cart("preview") };
      if (type === "form") {
        var formGrid = el("div", "vf-form-layout");
        var formHead = heading(section); formHead.classList.add("vf-reveal");
        var facts = contactEntries(site.contact).slice(0, 3);
        if (facts.length) {
          var factList = el("div", "vf-form-facts");
          facts.forEach(function (f) { var row = el(f.href ? "a" : "span", "vf-form-fact"); if (f.href) { row.href = f.href; if (f.external) { row.target = "_blank"; row.rel = "noopener noreferrer"; } } row.appendChild(icon(f.icon)); row.appendChild(el("span", "", f.value)); factList.appendChild(row); });
          formHead.appendChild(factList);
        }
        formGrid.appendChild(formHead);
        formGrid.appendChild(renderForm(section, ctx));
        inner.appendChild(formGrid);
        return block;
      }
      if (type === "split") { inner.appendChild(renderSplit(section, ctx)); return block; }
      var specialHead = el("div", "vf-special-head vf-reveal");
      specialHead.appendChild(heading(section));
      if (type === "featured" || type === "categories") {
        var shopAt = shopPageIndex(site);
        if (shopAt >= 0 && shopAt !== options.pageIndexNow) {
          var viewAll = linkTo("/" + site.pages[shopAt].slug, section.buttonLabel || "View all", "vf-site-button secondary", linker, options);
          viewAll.appendChild(icon("arrow", "vf-btn-icon"));
          specialHead.appendChild(viewAll);
        }
      }
      inner.appendChild(specialHead);
      inner.appendChild(renderSpecial(type, section, ctx));
      return block;
    }

    if (type === "about") {
      var aboutImage = image(section.imageUrl, section.imageAlt || section.heading, "vf-site-about-image", 1200);
      var aboutGrid = el("div", "vf-site-split" + (aboutImage ? "" : " no-image"));
      if (aboutImage) { var fig = el("div", "vf-site-about-media vf-reveal"); fig.appendChild(aboutImage); aboutGrid.appendChild(fig); }
      var aboutCopy = heading(section);
      aboutCopy.classList.add("vf-reveal");
      if ((section.items || []).length) {
        var checks = el("ul", "vf-site-checks");
        section.items.forEach(function (item) { var li = el("li"); li.appendChild(icon(item.icon || "check")); var t = el("span"); t.appendChild(el("strong", "", item.title)); if (item.body) t.appendChild(el("span", "", " " + item.body)); li.appendChild(t); checks.appendChild(li); });
        aboutCopy.appendChild(checks);
      }
      if (section.quote) aboutCopy.appendChild(el("blockquote", "vf-site-inline-quote", section.quote));
      addButtons(aboutCopy, section, linker, options);
      aboutGrid.appendChild(aboutCopy);
      inner.appendChild(aboutGrid);
      return block;
    }

    if (type === "faq") {
      var faqGrid = el("div", "vf-site-faq-grid");
      var faqHead = heading(section);
      addButtons(faqHead, section, linker, options);
      faqGrid.appendChild(faqHead);
      faqGrid.appendChild(renderFaq(section));
      inner.appendChild(faqGrid);
      return block;
    }

    var head = heading(section);
    head.classList.add("vf-reveal");
    inner.appendChild(head);
    var sectionImage = image(section.imageUrl, section.imageAlt || section.heading, "vf-site-section-image", 1600);
    if (sectionImage) inner.appendChild(sectionImage);
    var items = section.items || [];
    if (items.length) {
      if (type === "gallery") inner.appendChild(renderGallery(section));
      else if (type === "process" || type === "timeline") inner.appendChild(renderSteps(section));
      else if (type === "stats") inner.appendChild(renderStats(section));
      else if (type === "pricing") inner.appendChild(renderPricing(section));
      else if (type === "menu") inner.appendChild(renderMenu(section));
      else if (type === "testimonial") inner.appendChild(renderQuotes(section));
      else if (type === "logos") inner.appendChild(renderLogos(section));
      else inner.appendChild(renderCards(section));
    } else if (type === "testimonial" && section.quote) inner.appendChild(renderQuotes(section));
    if (section.quote && type !== "testimonial") inner.appendChild(el("blockquote", "vf-site-inline-quote", section.quote));
    var foot = el("div", "vf-site-section-foot");
    addButtons(foot, section, linker, options);
    if (foot.childNodes.length) inner.appendChild(foot);
    return block;
  }

  function primaryAction(site, linker, options) {
    var c = site.contact || {};
    if (c.whatsapp) return { label: "Chat on WhatsApp", href: waLink(c.whatsapp), external: true, icon: "whatsapp" };
    if (c.phone) return { label: "Call " + c.phone, short: "Call us", href: "tel:" + digits(c.phone), icon: "phone" };
    var contactIndex = -1;
    site.pages.forEach(function (p, i) { if (contactIndex < 0 && (p.slug === "contact" || (p.sections || []).some(function (s) { return s.type === "contact"; }))) contactIndex = i; });
    if (contactIndex >= 0) {
      var r = linker.resolve("#contact");
      return { label: "Get in touch", href: r.href, page: r.page };
    }
    return null;
  }

  // The owner's logo when there is one; otherwise a monogram and the name.
  function appendBrand(brand, site, onDark) {
    var logo = site.brand && site.brand.logo ? image(site.brand.logo, site.siteName, "vf-site-logo", 520) : null;
    if (logo) { brand.classList.add("has-logo"); brand.appendChild(logo); if (onDark) brand.appendChild(el("span", "vf-site-brand-name", site.siteName)); return; }
    brand.appendChild(el("span", "vf-site-brand-mark", String(site.siteName || "W").trim().charAt(0).toUpperCase()));
    brand.appendChild(el("span", "vf-site-brand-name", site.siteName));
  }
  function storeInUse(site) {
    return site.pages.some(function (p) { return (p.sections || []).some(function (s) { return s.type === "shop" || s.type === "featured" || s.type === "categories"; }); });
  }
  function buildHeader(site, selected, linker, options) {
    var header = el("header", "vf-site-nav");
    var bar = el("div", "vf-site-nav-inner");
    header.appendChild(bar);
    var brand = el("a", "vf-site-brand");
    brand.href = options.preview ? "#" : linker.pageUrl(0);
    if (options.preview) brand.addEventListener("click", function (e) { e.preventDefault(); if (options.onPageChange) options.onPageChange(0); });
    appendBrand(brand, site);
    bar.appendChild(brand);
    var nav = el("nav", "vf-site-nav-links");
    nav.setAttribute("aria-label", "Main");
    site.pages.forEach(function (p, index) {
      var a = el("a", index === selected ? "active" : "", p.title || "Page " + (index + 1));
      a.href = options.preview ? "#" : linker.pageUrl(index);
      if (index === selected) a.setAttribute("aria-current", "page");
      if (options.preview) a.addEventListener("click", function (e) { e.preventDefault(); if (options.onPageChange) options.onPageChange(index); });
      nav.appendChild(a);
    });
    var action = primaryAction(site, linker, options);
    if (action) {
      var cta = el("a", "vf-site-nav-cta");
      cta.href = action.href;
      if (action.external) { cta.target = "_blank"; cta.rel = "noopener noreferrer"; }
      if (options.preview) cta.addEventListener("click", function (e) { e.preventDefault(); if (typeof action.page === "number" && options.onPageChange) options.onPageChange(action.page); });
      if (action.icon) cta.appendChild(icon(action.icon));
      cta.appendChild(el("span", "", action.short || action.label));
      nav.appendChild(cta);
    }
    bar.appendChild(nav);
    var ctx = options._ctx;
    if (ctx && storeInUse(site) && storeOf(site).ordering && storeOf(site).ordering.cart) {
      var cartBtn = el("button", "vf-site-cart-button"); cartBtn.type = "button"; cartBtn.setAttribute("aria-label", "Open cart");
      cartBtn.appendChild(icon("bag"));
      var badge = el("span", "vf-site-cart-count", ""); cartBtn.appendChild(badge);
      var sync = function () { var n = ctx.cart.count(); badge.textContent = n ? String(n) : ""; badge.hidden = !n; };
      ctx.cart.listeners.push(sync); sync();
      cartBtn.addEventListener("click", function () { openCart(ctx); });
      bar.appendChild(cartBtn);
    }
    var toggle = el("button", "vf-site-menu-toggle");
    toggle.type = "button";
    toggle.setAttribute("aria-label", "Open menu");
    toggle.setAttribute("aria-expanded", "false");
    toggle.appendChild(icon("menu"));
    toggle.addEventListener("click", function () {
      var open = header.classList.toggle("is-open");
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
      toggle.replaceChildren(icon(open ? "close" : "menu"));
    });
    nav.addEventListener("click", function (e) { if (e.target.closest("a")) { header.classList.remove("is-open"); toggle.setAttribute("aria-expanded", "false"); toggle.replaceChildren(icon("menu")); } });
    bar.appendChild(toggle);
    return header;
  }

  function buildFooter(site, data, linker, options) {
    var footer = el("footer", "vf-site-footer");
    footer.id = "vf-site-footer";
    var inner = el("div", "vf-site-footer-inner");
    var about = el("div", "vf-site-footer-brand");
    var brand = el("div", "vf-site-brand");
    appendBrand(brand, site, true);
    about.appendChild(brand);
    if (site.tagline) about.appendChild(el("p", "", site.tagline));
    var social = socials(site.contact);
    if (social.length) {
      var row = el("div", "vf-site-social");
      social.forEach(function (s) { var a = el("a", "", s.label); a.href = s.href; a.target = "_blank"; a.rel = "noopener noreferrer"; row.appendChild(a); });
      about.appendChild(row);
    }
    inner.appendChild(about);
    var pagesCol = el("div", "vf-site-footer-col");
    pagesCol.appendChild(el("h4", "", "Explore"));
    site.pages.forEach(function (p, index) {
      var a = el("a", "", p.title);
      a.href = options.preview ? "#" : linker.pageUrl(index);
      if (options.preview) a.addEventListener("click", function (e) { e.preventDefault(); if (options.onPageChange) options.onPageChange(index); });
      pagesCol.appendChild(a);
    });
    inner.appendChild(pagesCol);
    var entries = contactEntries(site.contact);
    if (entries.length) {
      var contactCol = el("div", "vf-site-footer-col");
      contactCol.appendChild(el("h4", "", "Contact"));
      entries.forEach(function (entry) {
        var item = el(entry.href ? "a" : "span", "vf-site-footer-contact");
        if (entry.href) { item.href = entry.href; if (entry.external) { item.target = "_blank"; item.rel = "noopener noreferrer"; } }
        item.appendChild(icon(entry.icon));
        item.appendChild(el("span", "", entry.value));
        contactCol.appendChild(item);
      });
      inner.appendChild(contactCol);
    }
    footer.appendChild(inner);
    var bottom = el("div", "vf-site-footer-bottom");
    bottom.appendChild(el("span", "", "© " + new Date().getFullYear() + " " + site.siteName + ". All rights reserved."));
    if (!data.branding || data.branding.showPoweredBy !== false) {
      var powered = el("a", "vf-site-powered", "Website built with VerifyFlow");
      powered.href = "https://www.verifyflow.live/website-builder";
      powered.target = "_blank"; powered.rel = "noopener";
      bottom.appendChild(powered);
    }
    footer.appendChild(bottom);
    return footer;
  }

  function setupReveal(root, options) {
    var targets = root.querySelectorAll(".vf-reveal");
    if (options.preview || prefersReducedMotion() || !("IntersectionObserver" in global)) {
      targets.forEach(function (t) { t.classList.add("is-in"); });
      return;
    }
    root.classList.add("vf-animate");
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) { entry.target.classList.add("is-in"); observer.unobserve(entry.target); }
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
    targets.forEach(function (t) { observer.observe(t); });
  }

  // Loads the site's Google Fonts once per page.
  function loadFonts(names) {
    names.filter(Boolean).forEach(function (name) {
      var id = "vf-font-" + name.replace(/\s+/g, "-").toLowerCase();
      if (document.getElementById(id)) return;
      var link = document.createElement("link");
      link.id = id; link.rel = "stylesheet";
      link.href = "https://fonts.googleapis.com/css2?family=" + encodeURIComponent(name).replace(/%20/g, "+") + ":wght@400;500;600;700&display=swap";
      document.head.appendChild(link);
    });
  }
  function render(root, data, options) {
    options = options || {};
    var site = data.siteData || data;
    if (!site || !Array.isArray(site.pages) || !site.pages.length) throw new Error("This website draft has no pages.");
    site.siteName = site.siteName || data.name || "Website";
    var brand = site.brand || {};
    var primary = brand.primary || "#15243a", accent = brand.accent || "#b8ec74";
    root.replaceChildren();
    root.classList.add("vf-published-site");
    root.style.setProperty("--site-primary", primary);
    root.style.setProperty("--site-accent", accent);
    root.style.setProperty("--site-bg", brand.background || "#ffffff");
    root.style.setProperty("--site-text", brand.text || "#172238");
    root.style.setProperty("--site-on-primary", onColor(primary));
    root.style.setProperty("--site-on-accent", onColor(accent));
    var font = String(brand.fontFamily || "Inter").replace(/[^A-Za-z ]/g, "");
    loadFonts([font, String(brand.bodyFont || "").replace(/[^A-Za-z ]/g, "")]);
    var serif = /Playfair|Lora|Fraunces|Cormorant/.test(font);
    root.style.setProperty("--site-heading-font", "'" + font + "', " + (serif ? "Georgia, serif" : "Inter, Arial, sans-serif"));
    root.style.setProperty("--site-font", serif ? "Inter, Arial, sans-serif" : "'" + font + "', Inter, Arial, sans-serif");
    var selected = options.pageSlug
      ? Math.max(0, site.pages.findIndex(function (p) { return p.slug === options.pageSlug; }))
      : Math.max(0, Math.min(site.pages.length - 1, Number(options.pageIndex) || 0));
    var linker = makeLinker(site, selected, options);
    var theme = site.theme || {};
    ["modern", "luxe", "tech", "corporate", "fresh", "bold", "minimal", "editorial"].forEach(function (t) { root.classList.remove("theme-" + t); });
    ["sharp", "soft", "round"].forEach(function (r) { root.classList.remove("radius-" + r); });
    root.classList.add("theme-" + (theme.preset || "modern"), "radius-" + (theme.radius || "soft"));
    root.classList.toggle("is-dark", theme.dark === true || theme.preset === "tech");
    if (site.brand && site.brand.bodyFont) root.style.setProperty("--site-font", "'" + String(site.brand.bodyFont).replace(/[^A-Za-z ]/g, "") + "', Inter, Arial, sans-serif");
    options.pageIndexNow = selected;
    var cartKey = options.preview ? "preview-" + (site.siteName || "") : (options.siteSlug || location.hostname);
    if (!root._vfCart || root._vfCartKey !== cartKey) { root._vfCart = new Cart(cartKey); root._vfCartKey = cartKey; }
    root._vfCart.listeners = [];
    options._ctx = { site: site, linker: linker, options: options, cart: root._vfCart };
    if (site.announcement && site.announcement.text) {
      var ann = el(site.announcement.url ? "a" : "div", "vf-site-announce", site.announcement.text);
      if (site.announcement.url) { var r = linker.resolve(site.announcement.url); ann.href = r.href; }
      root.appendChild(ann);
    }
    root.appendChild(buildHeader(site, selected, linker, options));
    var page = site.pages[selected];
    var main = el("main", "vf-site-main");
    (page.sections || []).forEach(function (section, index) { main.appendChild(renderSection(section, index, site, linker, options)); });
    root.appendChild(main);
    root.appendChild(buildFooter(site, data, linker, options));

    if (!options.preview) {
      var old = document.querySelector(".vf-site-float");
      if (old) old.remove();
      var c = site.contact || {};
      if (c.whatsapp) {
        var float = el("a", "vf-site-float");
        float.href = waLink(c.whatsapp);
        float.target = "_blank"; float.rel = "noopener noreferrer";
        float.setAttribute("aria-label", "Chat with " + site.siteName + " on WhatsApp");
        float.appendChild(icon("whatsapp"));
        document.body.appendChild(float);
      }
      var seo = site.seo || {};
      document.title = selected === 0 ? (seo.title || site.siteName) : (page.title + " — " + site.siteName);
      var description = document.querySelector('meta[name="description"]');
      if (!description) { description = document.createElement("meta"); description.name = "description"; document.head.appendChild(description); }
      description.content = page.description || seo.description || site.tagline || "";
      var theme = document.querySelector('meta[name="theme-color"]');
      if (theme) theme.content = primary;
      document.documentElement.lang = document.documentElement.lang || "en";
    }
    setupReveal(root, options);
    if (options.focusSectionId) {
      var focus = root.querySelector('[data-section-id="' + String(options.focusSectionId).replace(/[^a-zA-Z0-9_-]/g, "") + '"]');
      if (focus) focus.classList.add("is-selected");
    }
  }
  global.VerifyFlowSiteRenderer = { render: render, icons: Object.keys(ICONS) };
})(window);
