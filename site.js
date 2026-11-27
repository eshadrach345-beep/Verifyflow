"use strict";
(() => {
  const root = document.getElementById("vf-published-site");
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = String(text); return n; };
  const safeUrl = value => /^(https:\/\/|mailto:|tel:|#|\/)/i.test(String(value || "")) && !String(value).startsWith("//") ? String(value) : "#";
  function render(data) {
    const site = data.siteData;
    document.title = (site.siteName || data.name || "Website") + " — VerifyFlow";
    root.style.setProperty("--site-primary", site.brand.primary);
    root.style.setProperty("--site-accent", site.brand.accent);
    root.style.setProperty("--site-bg", site.brand.background);
    root.style.setProperty("--site-text", site.brand.text);
    root.replaceChildren();
    const nav = el("header", "vf-site-nav");
    nav.append(el("strong", "", site.siteName || data.name));
    const navLinks = el("nav", "");
    site.pages.forEach((page, index) => {
      const link = el("a", "", page.title || "Page " + (index + 1));
      link.href = "#vf-page-" + index;
      navLinks.append(link);
    });
    nav.append(navLinks); root.append(nav);
    site.pages.forEach((page, pageIndex) => {
      const pageRoot = el("div", "vf-site-page"); pageRoot.id = "vf-page-" + pageIndex;
      page.sections.forEach(section => {
        const block = el("section", "vf-site-section" + (section.type === "hero" ? " hero" : ""));
        const inner = el("div", "vf-site-container");
        if (section.eyebrow) inner.append(el("div", "vf-site-eyebrow", section.eyebrow));
        inner.append(el(section.type === "hero" ? "h1" : "h2", "", section.heading || ""));
        if (section.body) inner.append(el("p", "", section.body));
        if (Array.isArray(section.items) && section.items.length) {
          const cards = el("div", "vf-site-items");
          section.items.forEach(item => {
            const card = el("article", "");
            card.append(el("strong", "", item.title));
            card.append(el("span", "", item.body));
            cards.append(card);
          });
          inner.append(cards);
        }
        if (section.buttonLabel) {
          const link = el("a", "vf-site-button", section.buttonLabel);
          link.href = safeUrl(section.buttonUrl);
          link.rel = "noopener noreferrer";
          if (/^https:\/\//i.test(link.href)) link.target = "_blank";
          inner.append(link);
        }
        block.append(inner); pageRoot.append(block);
      });
      root.append(pageRoot);
    });
    if (data.branding?.showPoweredBy !== false) root.append(el("footer", "vf-site-footer", "Website built with VerifyFlow · " + (site.siteName || data.name)));
  }
  const slug = new URLSearchParams(location.search).get("site") || "";
  if (!/^[a-z0-9][a-z0-9-]{1,80}$/.test(slug)) {
    root.replaceChildren(el("div", "vf-site-error", "This website link is invalid."));
    return;
  }
  fetch("/api/website-builder?site=" + encodeURIComponent(slug), { cache: "no-store", headers: { Accept: "application/json" } })
    .then(async response => {
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || "Website not found.");
      return data;
    })
    .then(render)
    .catch(error => root.replaceChildren(el("div", "vf-site-error", error.message)));
})();
