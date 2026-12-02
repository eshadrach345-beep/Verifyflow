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
    menu: "M4 7h16M4 12h16M4 17h16",
    close: "M6 6l12 12M18 6L6 18",
    arrow: "M5 12h14M13 6l6 6-6 6",
    whatsapp: "M12 3a9 9 0 0 0-7.8 13.5L3 21l4.6-1.2A9 9 0 1 0 12 3zM8.8 8.2c.3-.6.6-.6.9-.6h.6c.2 0 .4 0 .6.5l.8 1.9c.1.2.1.4 0 .6l-.4.6-.4.4c-.1.1-.3.3-.1.6.2.3.8 1.4 1.8 2.2 1.2 1 2.1 1.3 2.4 1.4.3.1.5.1.6-.1l.8-1c.2-.3.4-.2.6-.1l1.8.9c.3.1.4.2.5.3.1.2.1.9-.2 1.6-.3.7-1.6 1.4-2.2 1.4-.6.1-1.2.3-4-.8-3.3-1.4-5.4-4.8-5.5-5-.2-.2-1.3-1.8-1.3-3.4 0-1.5.8-2.3 1.1-2.6z"
  };
  var SECTION_TYPES = ["hero", "features", "services", "about", "process", "stats", "testimonial", "contact", "cta", "faq", "gallery", "team", "pricing", "logos", "portfolio", "products", "newsletter", "banner", "locations", "menu", "timeline"];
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
  function safeImage(value) {
    try {
      var url = new URL(String(value || ""));
      return url.protocol === "https:" && url.hostname === "images.unsplash.com" ? url.toString() : "";
    } catch (_) { return ""; }
  }
  function sized(url, width) {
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

  function renderSection(section, index, site, linker, options) {
    var type = SECTION_TYPES.indexOf(section.type) >= 0 ? section.type : "features";
    var layout = section.layout || "";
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

  function buildHeader(site, selected, linker, options) {
    var header = el("header", "vf-site-nav");
    var bar = el("div", "vf-site-nav-inner");
    header.appendChild(bar);
    var brand = el("a", "vf-site-brand");
    brand.href = options.preview ? "#" : linker.pageUrl(0);
    if (options.preview) brand.addEventListener("click", function (e) { e.preventDefault(); if (options.onPageChange) options.onPageChange(0); });
    brand.appendChild(el("span", "vf-site-brand-mark", String(site.siteName || "W").trim().charAt(0).toUpperCase()));
    brand.appendChild(el("span", "vf-site-brand-name", site.siteName));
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
    brand.appendChild(el("span", "vf-site-brand-mark", String(site.siteName || "W").trim().charAt(0).toUpperCase()));
    brand.appendChild(el("span", "vf-site-brand-name", site.siteName));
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
    var serif = /Playfair|Lora/.test(font);
    root.style.setProperty("--site-heading-font", "'" + font + "', " + (serif ? "Georgia, serif" : "Inter, Arial, sans-serif"));
    root.style.setProperty("--site-font", serif ? "Inter, Arial, sans-serif" : "'" + font + "', Inter, Arial, sans-serif");
    var selected = options.pageSlug
      ? Math.max(0, site.pages.findIndex(function (p) { return p.slug === options.pageSlug; }))
      : Math.max(0, Math.min(site.pages.length - 1, Number(options.pageIndex) || 0));
    var linker = makeLinker(site, selected, options);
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
