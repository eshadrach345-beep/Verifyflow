"use strict";
(function (global) {
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }
  function safeLink(value) {
    const text = String(value || "").trim();
    return /^(https:\/\/|mailto:|tel:|#|\/)/i.test(text) && !text.startsWith("//") ? text : "#vf-site-footer";
  }
  function safeImage(value) {
    try {
      const url = new URL(String(value || ""));
      return url.protocol === "https:" && url.hostname === "images.unsplash.com" ? url.toString() : "";
    } catch (_) { return ""; }
  }
  function image(src, alt, className) {
    const url = safeImage(src);
    if (!url) return null;
    const frame = el("div", className || "vf-site-image");
    const img = el("img", "", "");
    img.src = url;
    img.alt = alt || "";
    img.loading = "lazy";
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    img.addEventListener("error", function () { frame.remove(); });
    frame.append(img);
    return frame;
  }
  function addButton(parent, label, href, secondary) {
    if (!label) return;
    const link = el("a", "vf-site-button" + (secondary ? " secondary" : ""), label);
    link.href = safeLink(href);
    link.rel = "noopener noreferrer";
    if (/^https:\/\//i.test(link.href)) link.target = "_blank";
    parent.append(link);
  }
  function renderItems(section) {
    if (!Array.isArray(section.items) || !section.items.length) return null;
    const type = section.type;
    if (type === "faq") {
      const list = el("div", "vf-site-faq");
      section.items.forEach(function (item, index) {
        const details = el("details", "vf-site-faq-item");
        if (index === 0) details.open = true;
        details.append(el("summary", "", item.title), el("p", "", item.body));
        list.append(details);
      });
      return list;
    }
    if (type === "process" || type === "timeline") {
      const list = el("ol", "vf-site-steps");
      section.items.forEach(function (item, index) {
        const li = el("li", "");
        li.append(el("span", "vf-site-step-number", String(index + 1).padStart(2, "0")));
        const copy = el("div", "vf-site-step-copy");
        copy.append(el("strong", "", item.title), el("p", "", item.body));
        li.append(copy);
        list.append(li);
      });
      return list;
    }
    if (type === "stats") {
      const stats = el("div", "vf-site-stats");
      section.items.forEach(function (item) {
        const card = el("article", "");
        card.append(el("strong", "vf-site-stat-value", item.value || item.title), el("span", "vf-site-stat-label", item.body));
        stats.append(card);
      });
      return stats;
    }
    if (type === "logos") {
      const logos = el("div", "vf-site-logos");
      section.items.forEach(function (item) { logos.append(el("span", "", item.title)); });
      return logos;
    }
    if (type === "testimonial") {
      const quotes = el("div", "vf-site-quotes");
      section.items.forEach(function (item) {
        const card = el("blockquote", "");
        card.append(el("p", "", item.body || item.title));
        if (item.label || item.meta) card.append(el("cite", "", [item.label, item.meta].filter(Boolean).join(" · ")));
        quotes.append(card);
      });
      if (section.quote) {
        const quote = el("blockquote", "");
        quote.append(el("p", "", section.quote));
        if (section.author) quote.append(el("cite", "", section.author));
        quotes.append(quote);
      }
      return quotes;
    }
    const cards = el("div", "vf-site-cards type-" + type);
    section.items.forEach(function (item, index) {
      const card = el("article", "vf-site-card");
      const visual = image(item.imageUrl, item.imageAlt || item.title, "vf-site-card-image");
      if (visual) card.append(visual);
      if (item.label) card.append(el("span", "vf-site-card-label", item.label));
      card.append(el("h3", "", item.title || "Explore"));
      if (item.body) card.append(el("p", "", item.body));
      if (item.meta) card.append(el("small", "vf-site-card-meta", item.meta));
      if (item.href) {
        const link = el("a", "vf-site-card-link", "Learn more");
        link.href = safeLink(item.href);
        card.append(link);
      }
      cards.append(card);
    });
    return cards;
  }
  function renderSection(section) {
    const allowed = ["hero", "features", "services", "about", "process", "stats", "testimonial", "contact", "cta", "faq", "gallery", "team", "pricing", "logos", "portfolio", "products", "newsletter", "banner", "locations", "menu", "timeline"];
    const type = allowed.indexOf(section.type) >= 0 ? section.type : "features";
    const block = el("section", "vf-site-section type-" + type + (section.layout ? " layout-" + section.layout : "") + (section.background ? " bg-" + section.background : ""));
    block.id = ["about","services","contact","products","gallery","faq"].includes(type) ? type : String(section.id || "");
    const inner = el("div", "vf-site-container");
    if (type === "hero") {
      const copy = el("div", "vf-site-hero-copy");
      if (section.eyebrow) copy.append(el("div", "vf-site-eyebrow", section.eyebrow));
      copy.append(el("h1", "", section.heading || "Welcome"));
      if (section.body) copy.append(el("p", "", section.body));
      const actions = el("div", "vf-site-actions");
      addButton(actions, section.buttonLabel, section.buttonUrl, false);
      addButton(actions, section.secondaryButtonLabel, section.secondaryButtonUrl, true);
      if (actions.childNodes.length) copy.append(actions);
      inner.append(copy);
      const visual = image(section.imageUrl, section.imageAlt || section.heading, "vf-site-hero-image");
      if (visual) inner.append(visual);
      else block.classList.add("no-image");
    } else {
      if (section.eyebrow) inner.append(el("div", "vf-site-eyebrow", section.eyebrow));
      if (section.heading) inner.append(el("h2", "", section.heading));
      if (section.body) inner.append(el("p", "vf-site-section-intro", section.body));
      const visual = image(section.imageUrl, section.imageAlt || section.heading, "vf-site-section-image");
      if (type === "about" && visual) {
        const copy = el("div", "vf-site-about-copy");
        const imageWrap = visual;
        while (inner.firstChild) copy.append(inner.firstChild);
        inner.append(imageWrap, copy);
      } else if (visual) {
        inner.append(visual);
      }
      const items = renderItems(section);
      if (items) inner.append(items);
      if (section.quote && type !== "testimonial") inner.append(el("blockquote", "vf-site-inline-quote", section.quote));
      const actions = el("div", "vf-site-actions");
      addButton(actions, section.buttonLabel, section.buttonUrl, false);
      addButton(actions, section.secondaryButtonLabel, section.secondaryButtonUrl, true);
      if (actions.childNodes.length) inner.append(actions);
      if (type === "contact" || type === "newsletter") block.classList.add("type-contact-panel");
    }
    block.append(inner);
    return block;
  }
  function render(root, data, options) {
    options = options || {};
    const site = data.siteData || data;
    if (!site || !Array.isArray(site.pages)) throw new Error("This website draft has no pages.");
    const brand = site.brand || {};
    root.replaceChildren();
    root.style.setProperty("--site-primary", brand.primary || "#15243a");
    root.style.setProperty("--site-accent", brand.accent || "#b8ec74");
    root.style.setProperty("--site-bg", brand.background || "#ffffff");
    root.style.setProperty("--site-text", brand.text || "#172238");
    root.style.setProperty("--site-font", "'" + String(brand.fontFamily || "Inter").replace(/[^A-Za-z ]/g, "") + "', Inter, Arial, sans-serif");
    const siteName = site.siteName || data.name || "Website";
    const slug = options.siteSlug || "";
    const selectedPage = options.pageSlug
      ? Math.max(0, site.pages.findIndex(function (page) { return page.slug === options.pageSlug; }))
      : Math.max(0, Math.min(site.pages.length - 1, Number(options.pageIndex) || 0));
    const nav = el("header", "vf-site-nav");
    const brandLink = el(options.preview ? "span" : "a", "vf-site-brand", siteName);
    if (!options.preview) brandLink.href = "?site=" + encodeURIComponent(slug) + "&page=home";
    nav.append(brandLink);
    const navLinks = el("nav", "vf-site-nav-links");
    site.pages.forEach(function (page, index) {
      let link;
      if (options.preview) {
        link = el("button", index === selectedPage ? "active" : "", page.title || "Page " + (index + 1));
        link.type = "button";
        link.addEventListener("click", function () { if (typeof options.onPageChange === "function") options.onPageChange(index); });
      } else {
        link = el("a", index === selectedPage ? "active" : "", page.title || "Page " + (index + 1));
        link.href = "?site=" + encodeURIComponent(slug) + "&page=" + encodeURIComponent(page.slug);
      }
      navLinks.append(link);
    });
    nav.append(navLinks);
    root.append(nav);
    const page = site.pages[selectedPage] || site.pages[0];
    const main = el("main", "vf-site-main");
    page.sections.forEach(function (section) { main.append(renderSection(section)); });
    root.append(main);
    const footer = el("footer", "vf-site-footer");
    footer.id = "vf-site-footer";
    footer.append(el("strong", "", siteName));
    if (site.tagline) footer.append(el("p", "", site.tagline));
    const footerNav = el("nav", "");
    site.pages.forEach(function (entry) {
      const a = el("a", "", entry.title);
      a.href = options.preview ? "#vf-site-footer" : "?site=" + encodeURIComponent(slug) + "&page=" + encodeURIComponent(entry.slug);
      footerNav.append(a);
    });
    footer.append(footerNav);
    if (data.branding?.showPoweredBy !== false) footer.append(el("small", "", "Website built with VerifyFlow"));
    root.append(footer);
    if (!options.preview && site.seo) {
      document.title = site.seo.title || siteName;
      let description = document.querySelector('meta[name="description"]');
      if (!description) { description = document.createElement("meta"); description.name = "description"; document.head.append(description); }
      description.content = site.seo.description || site.tagline || "";
    }
  }
  global.VerifyFlowSiteRenderer = { render: render };
})(window);
