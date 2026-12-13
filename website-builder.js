"use strict";
(() => {
  const $ = id => document.getElementById(id);
  const SECTION_TYPES = ["hero", "shop", "featured", "categories", "form", "tracking", "calculator", "rates", "split", "map", "video", "features", "services", "about", "process", "stats", "testimonial", "contact", "cta", "faq", "gallery", "team", "pricing", "logos", "portfolio", "products", "newsletter", "banner", "locations", "menu", "timeline"];
  const TYPE_LABELS = { hero: "Hero banner", shop: "🛒 Store: all products", featured: "🛒 Store: featured products", categories: "🛒 Store: categories", form: "📝 Form (contact, booking, quote…)", tracking: "📦 Parcel tracking", calculator: "🧮 Loan / savings calculator", rates: "Rates table", split: "Image + text", map: "📍 Map", video: "▶ Video", features: "Features", services: "Services", about: "About", process: "Process / steps", stats: "Numbers", testimonial: "Testimonials", contact: "Contact", cta: "Call to action", faq: "FAQ", gallery: "Gallery", team: "Team", pricing: "Pricing", logos: "Logos", portfolio: "Portfolio", products: "Products (cards)", newsletter: "Newsletter", banner: "Banner", locations: "Locations", menu: "Menu / price list", timeline: "Timeline" };
  const LAYOUTS = ["split", "center", "overlay", "editorial", "cards", "wide", "masonry", "steps", "list", "quote"];
  const BACKGROUNDS = ["plain", "soft", "dark", "primary", "accent"];
  const ICONS = ["", "star", "shield", "heart", "clock", "truck", "chat", "leaf", "bolt", "check", "phone", "map", "calendar", "users", "camera", "cart", "tool", "book", "sparkle", "home", "briefcase", "gift", "globe", "award", "coffee", "scissors", "music", "plane", "ship", "box", "bank", "chart", "lock", "card", "percent", "wallet", "key", "car", "building", "cross", "graduation", "utensils", "target"];
  const CONTACT_FIELDS = [["phone", "Phone", "+234 803 000 0000"], ["whatsapp", "WhatsApp number", "+234 803 000 0000"], ["email", "Email", "hello@yourbusiness.com"], ["address", "Address or area served", "Lekki, Lagos"], ["hours", "Opening hours", "Mon–Sat, 9am–7pm"], ["instagram", "Instagram", "@yourbusiness"], ["facebook", "Facebook", "facebook.com/yourbusiness"], ["tiktok", "TikTok", "@yourbusiness"], ["x", "X (Twitter)", "@yourbusiness"], ["linkedin", "LinkedIn", "linkedin.com/company/…"], ["youtube", "YouTube", "youtube.com/@yourbusiness"]];
  const PALETTES = [["#14213d", "#fca311"], ["#0f3d2e", "#c8f000"], ["#3a0ca3", "#f72585"], ["#7a1f12", "#f2b134"], ["#0b3954", "#4cc9f0"], ["#1f1f1f", "#e9c46a"], ["#264653", "#e76f51"], ["#5b2a86", "#f0a6ca"]];
  const GENERATION_COST = 20, REWRITE_COST = 3;
  const state = { projects: [], plans: [], plan: null, subscription: null, credits: null, aiReady: false, activeId: null, pageIndex: 0, sectionId: null, device: window.innerWidth < 760 ? "mobile" : "desktop", busy: false, dirty: false, job: null, tab: "section" };
  let autosaveTimer = null, pollTimer = null, clockTimer = null;

  const make = (tag, cls, text) => { const node = document.createElement(tag); if (cls) node.className = cls; if (text !== undefined && text !== null) node.textContent = text; return node; };
  const active = () => state.projects.find(p => p.id === state.activeId) || null;
  const page = () => active()?.siteData?.pages?.[state.pageIndex] || null;
  const section = () => page()?.sections?.find(s => s.id === state.sectionId) || null;
  const money = cents => { const n = Number(cents || 0); return "$" + (n % 100 ? (n / 100).toFixed(2) : (n / 100).toLocaleString("en-US")); };
  const credits = () => Number(state.credits?.totalRemaining || 0);
  const newKey = prefix => window.crypto?.randomUUID?.() || prefix + "_" + Date.now() + "_" + Math.random().toString(36).slice(2, 14);
  const slugify = value => String(value || "page").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/['\u2019]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 42) || "page";

  function notice(text, type = "success", link) {
    const box = $("wb-message");
    box.hidden = !text; box.className = "wb-message " + type; box.textContent = text || "";
    if (link) { const a = make("a", "", link.label); a.href = link.href; if (link.external) { a.target = "_blank"; a.rel = "noopener"; } box.append(" ", a); }
    if (text && type !== "info") box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  async function api(body, query) {
    const options = { credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } };
    if (body) { options.method = "POST"; options.headers["Content-Type"] = "application/json"; options.body = JSON.stringify(body); }
    let response;
    try { response = await fetch("/api/website-builder" + (query || ""), options); }
    catch { const e = new Error("Connection problem. Check your internet and try again."); e.network = true; throw e; }
    let data = {}; try { data = await response.json(); } catch {}
    if (!response.ok || data.ok === false) { const error = new Error(data.error || "VerifyFlow could not complete this request."); error.status = response.status; error.data = data; throw error; }
    return data;
  }
  function setBusy(button, value, label) {
    if (!button) return;
    button.disabled = value;
    if (value) { button.dataset.oldLabel = button.textContent; button.textContent = label || "Working…"; }
    else if (button.dataset.oldLabel) { button.textContent = button.dataset.oldLabel; delete button.dataset.oldLabel; }
  }
  function markDirty() {
    state.dirty = true;
    drawSaveState();
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(() => { if (state.dirty && !state.busy && !state.job) saveDraft(false).catch(() => {}); }, 6000);
  }

  // ---------- Credits & plans ----------
  function drawCredits() {
    const c = state.credits || { totalRemaining: 0, freeRemaining: 0, paidRemaining: 0 };
    $("wb-credit-count").textContent = state.plan?.unlimited ? "Unlimited" : Number(c.totalRemaining).toLocaleString() + " credits";
    $("wb-credit-meter").style.width = Math.min(100, Number(c.totalRemaining) / Math.max(25, state.plan?.monthlyCredits || 25) * 100) + "%";
    $("wb-credit-note").textContent = !state.plan?.canBuild ? "Choose a plan to start building — from $5."
      : state.plan?.unlimited ? "Unlimited AI on your plan (fair use: 100 full builds per 30 days)."
      : c.totalRemaining < GENERATION_COST
      ? (c.totalRemaining <= 0 ? "AI credits used up." : "Not enough for a full build.") + " Top up from $3 below — your websites stay saved either way."
      : Number(c.freeRemaining) + " free + " + Number(c.paidRemaining) + " plan credits · enough for " + Math.floor(c.totalRemaining / GENERATION_COST) + " full build" + (Math.floor(c.totalRemaining / GENERATION_COST) === 1 ? "" : "s") + ".";
    $("wb-current-plan").textContent = state.plan?.name || "Free";
    const end = state.subscription?.endsAt ? new Date(state.subscription.endsAt) : null;
    $("wb-plan-expiry").textContent = state.subscription?.status === "active" && end ? "Active until " + end.toLocaleDateString() : "No active plan · plans from $5";
  }
  const TERM_OPTIONS = [[1, "1 month"], [3, "3 months"], [6, "6 months"], [12, "1 year"], [24, "2 years"]];
  state.term = 6;
  function drawPlans() {
    const sw = $("wb-term-switch");
    sw.replaceChildren();
    TERM_OPTIONS.forEach(([months, label]) => {
      const b = make("button", "wb-term" + (state.term === months ? " active" : ""), label);
      b.type = "button"; b.setAttribute("role", "radio"); b.setAttribute("aria-checked", state.term === months ? "true" : "false");
      if (months >= 3) b.append(make("small", "", "save " + ({ 3: 10, 6: 15, 12: 20, 24: 30 })[months] + "%"));
      b.addEventListener("click", () => { state.term = months; drawPlans(); });
      sw.append(b);
    });
    const root = $("wb-plan-grid"); root.replaceChildren();
    const currentCode = state.subscription?.status === "active" ? state.subscription.planCode : "free";
    state.plans.filter(p => p.code !== "free").forEach(p => {
      const term = (p.terms || []).find(t => t.months === state.term) || { priceMinor: p.priceMinor, months: 1, perMonthMinor: p.priceMinor, credits: p.monthlyCredits };
      const isCurrent = p.code === currentCode;
      const card = make("article", "wb-plan-card" + (p.code === "unlimited" ? " featured" : "") + (isCurrent ? " current" : ""));
      card.append(make("div", "wb-plan-label", isCurrent ? "YOUR PLAN" : p.code === "unlimited" ? "BEST VALUE · UNLIMITED AI" : p.code === "business" ? "FOR AGENCIES" : p.code === "pro" ? "MOST POPULAR" : "START HERE"));
      card.append(make("h3", "", p.name));
      const price = make("div", "wb-plan-price", money(term.priceMinor));
      price.append(make("small", "", " / " + (TERM_OPTIONS.find(t => t[0] === state.term) || [0, "month"])[1]));
      card.append(price);
      if (term.months > 1) card.append(make("small", "wb-plan-permonth", money(term.perMonthMinor) + " a month" + (term.savePercent ? " · save " + term.savePercent + "%" : "")));
      card.append(make("p", "wb-plan-description", (p.unlimited ? "Unlimited AI credits" : Number(term.credits).toLocaleString() + " AI credits") + " · " + p.maxPages + " pages · " + p.maxWebsites + " website" + (p.maxWebsites === 1 ? "" : "s")));
      const ul = make("ul"); (p.features || []).forEach(f => ul.append(make("li", "", f))); card.append(ul);
      const button = make("button", "wb-button " + (p.code === "unlimited" ? "wb-button-primary" : "wb-button-light"));
      button.type = "button";
      const q = term.quote || p.quote;
      if (!q || q.kind === "downgrade") { button.textContent = "Available after your plan ends"; button.disabled = true; }
      else {
        button.textContent = q.kind === "renew" ? "Extend · " + money(q.chargeMinor) : q.kind === "upgrade" ? "Upgrade · " + money(q.chargeMinor) + " today" : "Choose " + p.name + " · " + money(q.chargeMinor);
        button.addEventListener("click", () => buyPlan(p, button, term));
      }
      card.append(button);
      if (q && q.kind === "upgrade" && q.creditMinor) card.append(make("small", "wb-plan-note", money(q.creditMinor) + " off for the unused part of your plan"));
      root.append(card);
    });
    const packs = $("wb-pack-grid"); packs.replaceChildren();
    (state.creditPacks || []).forEach(pack => {
      const card = make("article", "wb-pack" + (pack.code === "medium" ? " best" : ""));
      if (pack.code === "medium") card.append(make("span", "wb-pack-badge", "BEST VALUE"));
      card.append(make("strong", "wb-pack-credits", pack.credits.toLocaleString()), make("span", "wb-pack-unit", "AI credits"), make("small", "wb-pack-note", pack.note));
      const b = make("button", "wb-button " + (pack.code === "medium" ? "wb-button-primary" : "wb-button-light"), "Buy · " + money(pack.priceMinor));
      b.type = "button"; b.addEventListener("click", () => buyPack(pack, b));
      card.append(b); packs.append(card);
    });
    $("wb-credit-packs").hidden = !(state.creditPacks || []).length || !state.plan?.canBuild || state.plan?.unlimited;
  }
  async function buyPack(pack, button) {
    if (state.signedOut) { location.href = "/account?returnTo=" + encodeURIComponent("/website-builder"); return; }
    if (!confirm("Buy " + pack.name + " for " + money(pack.priceMinor) + " from your VerifyFlow wallet? Credits last 90 days.")) return;
    setBusy(button, true, "Adding…");
    try {
      const result = await api({ action: "buy_credits", packCode: pack.code });
      state.credits = { ...state.credits, ...result.credits };
      drawCredits(); drawButtons();
      notice(result.message + " You now have " + credits() + " credits.", "success");
    } catch (e) {
      notice(e.message, "error", e.data?.code === "WALLET_INSUFFICIENT_FUNDS" ? { label: "Top up your wallet →", href: "/account?panel=wallet&amount=" + (pack.priceMinor / 100) + "#panel-wallet" } : null);
    } finally { setBusy(button, false); }
  }

  // ---------- Projects & pages ----------
  function drawProjects() {
    const root = $("wb-project-list"); root.replaceChildren();
    if (!state.projects.length) { root.append(make("div", "wb-empty-projects", "No websites yet. Create your first one — it takes about two minutes.")); return; }
    state.projects.forEach(p => {
      const b = make("button", "wb-project-item" + (p.id === state.activeId ? " active" : ""));
      b.type = "button"; b.dataset.projectId = p.id;
      const swatch = make("span", "wb-project-swatch"); swatch.style.background = p.siteData?.brand?.primary || "#222"; swatch.textContent = String(p.name || "W").charAt(0).toUpperCase();
      const text = make("span", "wb-project-text");
      text.append(make("strong", "", p.name), make("small", "", (state.job && state.job.projectId === p.id) ? "Building…" : p.publishedAt ? "Live · " + (p.siteData?.pages?.length || 1) + " pages" : "Draft · " + (p.siteData?.pages?.length || 1) + " pages"));
      b.append(swatch, text);
      root.append(b);
    });
  }
  function drawPagePicker() {
    const select = $("wb-page-select"); select.replaceChildren();
    (active()?.siteData.pages || []).forEach((p, index) => {
      const option = document.createElement("option"); option.value = String(index); option.textContent = p.title || "Page " + (index + 1); select.append(option);
    });
    select.value = String(state.pageIndex);
    select.disabled = !active();
    const title = $("wb-page-title");
    title.disabled = !page();
    if (document.activeElement !== title) title.value = page()?.title || "";
  }
  function drawSections() {
    const root = $("wb-section-list"); root.replaceChildren();
    const current = page();
    if (!current?.sections?.length) { root.append(make("p", "wb-inspector-empty", active() ? "This page has no sections yet. Add one below." : "Choose a website to edit its sections.")); return; }
    current.sections.forEach((s, i) => {
      const row = make("div", "wb-section-item" + (s.id === state.sectionId ? " active" : ""));
      row.dataset.sectionId = s.id;
      const pick = make("button", "wb-section-pick"); pick.type = "button"; pick.dataset.action = "select";
      pick.append(make("span", "wb-section-index", String(i + 1)), make("span", "wb-section-name", s.heading || TYPE_LABELS[s.type] || s.type), make("small", "", TYPE_LABELS[s.type] || s.type));
      const tools = make("span", "wb-section-tools");
      [["up", "↑", "Move up", i === 0], ["down", "↓", "Move down", i === current.sections.length - 1], ["duplicate", "⧉", "Duplicate", false], ["delete", "✕", "Delete", current.sections.length <= 1]].forEach(([action, label, title, disabled]) => {
        const b = make("button", "", label); b.type = "button"; b.dataset.action = action; b.title = title; b.setAttribute("aria-label", title + " section " + (i + 1)); b.disabled = disabled; tools.append(b);
      });
      row.append(pick, tools);
      root.append(row);
    });
  }

  // ---------- Section inspector ----------
  function field(label, key, value, kind = "text", options = null) {
    const wrap = make("label", "wb-field"); wrap.append(make("span", "", label));
    let control;
    if (options) {
      control = document.createElement("select");
      options.forEach(v => { const op = document.createElement("option"); op.value = v; op.textContent = (TYPE_LABELS[v] || (v ? v[0].toUpperCase() + v.slice(1) : "Automatic")); control.append(op); });
      control.value = value || options[0];
    } else if (kind === "multiline") { control = document.createElement("textarea"); control.rows = 4; control.value = value || ""; }
    else { control = document.createElement("input"); control.type = "text"; control.value = value || ""; }
    control.dataset.field = key; wrap.append(control); return wrap;
  }
  function itemEditor(s) {
    const wrap = make("div", "wb-items");
    const head = make("div", "wb-items-head"); head.append(make("strong", "", "Cards & list items"), make("small", "", (s.items || []).length + " of 8"));
    wrap.append(head);
    (s.items || []).forEach((item, index) => {
      const card = make("div", "wb-item"); card.dataset.index = String(index);
      const top = make("div", "wb-item-top");
      top.append(make("span", "", "Item " + (index + 1)));
      const tools = make("span", "wb-item-tools");
      [["item-up", "↑", index === 0], ["item-down", "↓", index === s.items.length - 1], ["item-delete", "✕", false]].forEach(([action, label, disabled]) => { const b = make("button", "", label); b.type = "button"; b.dataset.action = action; b.disabled = disabled; b.setAttribute("aria-label", action.replace("item-", "") + " item " + (index + 1)); tools.append(b); });
      top.append(tools); card.append(top);
      const inputs = [["title", "Title", item.title, 100], ["body", "Description", item.body, 420, true], ["value", "Price / number", item.value, 32], ["label", "Tag", item.label, 60], ["meta", "Small note", item.meta, 100]];
      inputs.forEach(([key, label, value, max, multi]) => {
        const l = make("label", "wb-item-field" + (multi ? " wide" : "")); l.append(make("span", "", label));
        const c = document.createElement(multi ? "textarea" : "input"); if (multi) c.rows = 2; c.maxLength = max; c.value = value || ""; c.dataset.itemField = key; l.append(c); card.append(l);
      });
      const iconLabel = make("label", "wb-item-field"); iconLabel.append(make("span", "", "Icon"));
      const iconSelect = document.createElement("select"); iconSelect.dataset.itemField = "icon";
      ICONS.forEach(name => { const o = document.createElement("option"); o.value = name; o.textContent = name || "None / number"; iconSelect.append(o); });
      iconSelect.value = item.icon || ""; iconLabel.append(iconSelect); card.append(iconLabel);
      wrap.append(card);
    });
    const add = make("button", "wb-button wb-button-light wb-add-item", "＋ Add item"); add.type = "button"; add.dataset.action = "item-add"; add.disabled = (s.items || []).length >= 8;
    wrap.append(add);
    return wrap;
  }
  function drawInspector() {
    const root = $("wb-inspector-fields"); root.replaceChildren();
    const s = section();
    if (!s) { root.append(make("p", "wb-inspector-empty", "Select a section in the list or click it in the preview.")); return; }
    const grid = make("div", "wb-field-grid");
    grid.append(
      field("Section type", "type", s.type, "text", SECTION_TYPES),
      field("Layout", "layout", s.layout || "", "text", [""].concat(LAYOUTS)),
      field("Background", "background", s.background || "", "text", [""].concat(BACKGROUNDS))
    );
    root.append(grid,
      field("Small heading", "eyebrow", s.eyebrow),
      field("Heading", "heading", s.heading),
      field("Text", "body", s.body, "multiline"));
    const buttons = make("details", "wb-more"); buttons.open = Boolean(s.buttonLabel || s.secondaryButtonLabel);
    buttons.append(make("summary", "", "Buttons"));
    const bgrid = make("div", "wb-field-grid two");
    bgrid.append(field("Main button text", "buttonLabel", s.buttonLabel), field("Main button link", "buttonUrl", s.buttonUrl), field("Second button text", "secondaryButtonLabel", s.secondaryButtonLabel), field("Second button link", "secondaryButtonUrl", s.secondaryButtonUrl));
    buttons.append(bgrid, make("small", "wb-hint", "Links: /contact opens another page, #faq jumps to a section, or a full https:// address."));
    const extra = make("details", "wb-more"); extra.open = Boolean(s.quote);
    extra.append(make("summary", "", "Image & quote"));
    extra.append(field("Image (chosen with “Choose a photo”)", "imageUrl", s.imageUrl), field("Image description", "imageAlt", s.imageAlt), field("Quote", "quote", s.quote, "multiline"), field("Quote author", "author", s.author));
    root.append(buttons, extra, itemEditor(s));
  }
  function drawContactEditor() {
    const root = $("wb-contact-editor"); root.replaceChildren();
    const p = active();
    if (!p) { root.append(make("p", "wb-inspector-empty", "Choose a website first.")); return; }
    p.siteData.contact = p.siteData.contact || {};
    CONTACT_FIELDS.forEach(([key, label, placeholder]) => {
      const l = make("label", "wb-field"); l.append(make("span", "", label));
      const input = document.createElement("input"); input.value = p.siteData.contact[key] || ""; input.placeholder = placeholder; input.dataset.contact = key; input.maxLength = key === "address" ? 200 : key === "hours" ? 160 : 200;
      if (key === "email") input.type = "email";
      if (key === "phone" || key === "whatsapp") input.inputMode = "tel";
      l.append(input); root.append(l);
    });
  }
  function drawStyle() {
    const p = active();
    ["wb-site-name", "wb-site-tagline", "wb-primary-color", "wb-accent-color", "wb-font-family", "wb-seo-title", "wb-seo-description"].forEach(id => { $(id).disabled = !p; });
    const palettes = $("wb-palettes"); palettes.replaceChildren();
    PALETTES.forEach(([primary, accent]) => {
      const b = make("button", "wb-palette"); b.type = "button"; b.disabled = !p; b.dataset.primary = primary; b.dataset.accent = accent;
      b.setAttribute("aria-label", "Use palette " + primary + " and " + accent);
      const a = make("i"); a.style.background = primary; const c = make("i"); c.style.background = accent; b.append(a, c); palettes.append(b);
    });
    if (!p) return;
    const keep = el => document.activeElement === el;
    if (!keep($("wb-site-name"))) $("wb-site-name").value = p.siteData.siteName || "";
    if (!keep($("wb-site-tagline"))) $("wb-site-tagline").value = p.siteData.tagline || "";
    $("wb-primary-color").value = p.siteData.brand.primary;
    $("wb-accent-color").value = p.siteData.brand.accent;
    $("wb-font-family").value = p.siteData.brand.fontFamily || "Inter";
    if (!keep($("wb-seo-title"))) $("wb-seo-title").value = p.siteData.seo?.title || "";
    if (!keep($("wb-seo-description"))) $("wb-seo-description").value = p.siteData.seo?.description || "";
  }
  // Desktop preview renders the site at a real 1280px width and scales it to fit,
  // so what you see matches a laptop screen instead of a squeezed tablet layout.
  function fitPreview() {
    const root = $("wb-preview"), frame = root.parentElement;
    if (state.device === "desktop" && root.classList.contains("vf-published-site")) {
      const zoom = Math.min(1, Math.max(0.2, (frame.clientWidth - 24) / 1280));
      root.style.width = "1280px"; root.style.zoom = String(zoom);
    } else { root.style.width = ""; root.style.zoom = ""; }
  }
  if ("ResizeObserver" in window) new ResizeObserver(() => fitPreview()).observe(document.querySelector(".wb-preview-frame"));
  function drawPreview() {
    const root = $("wb-preview");
    const project = active(), current = page();
    root.classList.toggle("is-mobile", state.device === "mobile");
    if (!project || !current) {
      root.classList.remove("vf-published-site");
      root.replaceChildren(make("div", "wb-preview-empty", state.projects.length ? "Choose a website on the left." : "Your website preview will appear here."));
      fitPreview();
      return;
    }
    if (!window.VerifyFlowSiteRenderer) { root.replaceChildren(make("div", "wb-preview-empty", "The preview could not load. Refresh the page.")); return; }
    try {
      window.VerifyFlowSiteRenderer.render(root, { name: project.name, siteData: project.siteData, branding: { showPoweredBy: state.plan?.removeBranding !== true } }, {
        preview: true, pageIndex: state.pageIndex, focusSectionId: state.sectionId,
        onPageChange: index => { state.pageIndex = index; state.sectionId = page()?.sections[0]?.id || null; drawEditor(); $("wb-preview").scrollTop = 0; }
      });
    } catch (error) { root.replaceChildren(make("div", "wb-preview-empty", error.message)); }
    fitPreview();
  }
  function drawSaveState() {
    const p = active();
    $("wb-status-dot").className = "wb-status-dot" + (state.job ? " building" : state.dirty ? " dirty" : p?.publishedAt ? " live" : "");
    $("wb-save-state").textContent = !p ? "Create a website to begin"
      : state.job && state.job.projectId === p.id ? "AI is building this website…"
      : state.dirty ? "Unsaved changes · autosaving"
      : p.publishedAt ? "Live · republish to show new edits" : "Draft saved";
    const liveDomain = p?.domain && p.domain.status === "live" ? p.domain.name : "";
    const live = liveDomain ? "https://" + liveDomain : p?.publishSlug && p.publishedAt ? "/s/" + p.publishSlug : "";
    $("wb-live-link").hidden = !live; $("wb-view-live").hidden = !live;
    const upsellHidden = (() => { try { return localStorage.getItem("wb-upsell-hidden-" + (p?.id || "")) === "1"; } catch { return false; } })();
    $("wb-upsell").hidden = !live || upsellHidden || Boolean(p?.domain) || Boolean((state.ownedDomains || []).length);
    if (live) {
      const base = slugify(p.businessName || p.name).replace(/-/g, "").slice(0, 30) || "yourbusiness";
      $("wb-upsell-email").textContent = "hello@" + base + ".com";
      $("wb-upsell-domain").href = "/domains?domain=" + encodeURIComponent(base + ".com");
    }
    if (live) { const full = live.startsWith("https://") ? live : location.origin + live; $("wb-live-url").href = live; $("wb-live-url").textContent = full.replace(/^https?:\/\//, ""); $("wb-view-live").href = live; }
  }
  // ---------- Your own domain (bought on VerifyFlow) ----------
  let domainPollTimer = null, domainPolls = 0;
  function domainBase(p) { return slugify(p.businessName || p.name).replace(/-/g, "").slice(0, 30) || "yourbusiness"; }
  function drawDomain() {
    const box = $("wb-domain-strip"), p = active();
    box.replaceChildren();
    box.hidden = !p || !p.publishedAt || Boolean(state.job);
    if (box.hidden) return;
    const icon = make("span", "wb-domain-icon", "🌐");
    const text = make("div", "wb-domain-text");
    const actions = make("div", "wb-domain-actions");
    const button = (label, cls, onClick) => { const b = make("button", "wb-button " + cls, label); b.type = "button"; b.addEventListener("click", () => onClick(b)); actions.append(b); return b; };
    const link = (label, cls, href, external) => { const a = make("a", "wb-button " + cls, label); a.href = href; if (external) { a.target = "_blank"; a.rel = "noopener"; } actions.append(a); return a; };
    if (p.domain && p.domain.name) {
      const live = p.domain.status === "live";
      const title = make("strong", "", p.domain.name);
      const pill = make("span", "wb-domain-pill " + (live ? "live" : "pending"), live ? "Live ✓" : "Connecting…");
      text.append(title, pill, make("p", "", live ? "Your website is live on your own domain." : "We've set everything up. It usually goes live within 10–60 minutes — you don't need to do anything."));
      if (live) link("Open ↗", "wb-button-primary", "https://" + p.domain.name, true);
      else button("Check now", "wb-button-light", b => checkDomain(p, b, true));
      button("Disconnect", "wb-button-ghost-dark", b => disconnectDomain(p, b));
      if (!live) scheduleDomainPoll(p);
    } else if (!state.plan?.customDomain) {
      text.append(make("strong", "", "Use your own domain"), make("p", "", "Put this website on a name like " + domainBase(p) + ".com. Connecting a domain is included in the Starter, Pro and Business plans."));
      link("See plans", "wb-button-primary", "#wb-plans");
    } else {
      const used = new Set(state.projects.filter(x => x.id !== p.id && x.domain).map(x => x.domain.name));
      const free = (state.ownedDomains || []).filter(d => !used.has(d));
      if (free.length) {
        text.append(make("strong", "", "Connect your domain"), make("p", "", "Choose one of your VerifyFlow domains. We set up the DNS and security certificate for you."));
        const select = document.createElement("select"); select.className = "wb-domain-select"; select.setAttribute("aria-label", "Your domains");
        free.forEach(d => { const o = document.createElement("option"); o.value = d; o.textContent = d; select.append(o); });
        actions.append(select);
        button("Connect", "wb-button-primary", b => connectDomain(p, select.value, b));
        link("Buy another", "wb-button-light", "/domains?domain=" + encodeURIComponent(domainBase(p) + ".com"));
      } else {
        text.append(make("strong", "", "Get your own domain"), make("p", "", "Buy " + domainBase(p) + ".com (or any name) on VerifyFlow and connect it here in one click — only VerifyFlow domains can be connected, so everything is set up for you."));
        link("Find my domain", "wb-button-primary", "/domains?domain=" + encodeURIComponent(domainBase(p) + ".com"));
      }
    }
    box.append(icon, text, actions);
  }
  async function connectDomain(p, domain, b) {
    if (!domain) return;
    if (!confirm("Connect " + domain + " to “" + p.name + "”? We'll point the domain to this website. Email records on the domain are not changed.")) return;
    setBusy(b, true, "Connecting…");
    try {
      const r = await api({ action: "connect_domain", projectId: p.id, domain });
      p.domain = r.domain; notice(r.message, "success"); drawDomain();
    } catch (e) { notice(e.message, "error", e.data?.code === "DOMAIN_NOT_OWNED" ? { label: "Buy a domain", href: "/domains?domain=" + encodeURIComponent(domain) } : e.data?.code === "PLAN_REQUIRED" ? { label: "See plans", href: "#wb-plans" } : null); }
    finally { setBusy(b, false); }
  }
  async function checkDomain(p, b, manual) {
    if (b) setBusy(b, true, "Checking…");
    try {
      const r = await api({ action: "domain_status", projectId: p.id });
      p.domain = r.domain;
      if (manual) notice(r.domain && r.domain.status === "live" ? r.domain.name + " is live!" : "Still connecting. The internet can take up to an hour to update — we'll keep checking.", r.domain && r.domain.status === "live" ? "success" : "info");
      drawDomain(); drawSaveState();
    } catch (e) { if (manual) notice(e.message, "error"); }
    finally { if (b) setBusy(b, false); }
  }
  function scheduleDomainPoll(p) {
    if (domainPollTimer || domainPolls > 30) return;
    domainPollTimer = setTimeout(async () => { domainPollTimer = null; domainPolls += 1; if (active() === p && p.domain && p.domain.status !== "live") await checkDomain(p, null, false); }, 60000);
  }
  async function disconnectDomain(p, b) {
    if (!confirm("Disconnect " + p.domain.name + " from this website? The website stays live on its VerifyFlow link.")) return;
    setBusy(b, true, "Disconnecting…");
    try { const r = await api({ action: "disconnect_domain", projectId: p.id }); p.domain = null; notice(r.message, "success"); drawDomain(); drawSaveState(); }
    catch (e) { notice(e.message, "error"); }
    finally { setBusy(b, false); }
  }

  function drawButtons() {
    const p = active(), busy = state.busy || Boolean(state.job);
    $("wb-save").disabled = !p || busy;
    $("wb-publish").disabled = !p || busy;
    $("wb-publish").textContent = p?.publishedAt ? "Republish" : "Publish";
    $("wb-generate").disabled = !p || busy || !state.aiReady || !state.plan?.canBuild || credits() < GENERATION_COST;
    $("wb-rewrite-section").disabled = !p || !section() || busy || !state.aiReady || credits() < REWRITE_COST;
    $("wb-new-project").disabled = Boolean(state.job);
    $("wb-hero-rebuild").hidden = !state.projects.length;
    $("wb-hero-rebuild").disabled = Boolean(state.job);
    $("wb-toolbar-rebuild").disabled = !p || busy;
    $("wb-ai-status").textContent = !state.plan?.canBuild ? "Choose a plan to build with AI — from $5."
      : !state.aiReady ? "AI building is temporarily unavailable. You can still edit and publish; please try AI again shortly."
      : credits() < REWRITE_COST ? "You're out of AI credits. Editing and publishing stay free; buy a credit pack or choose a plan for more AI help."
      : credits() < GENERATION_COST ? "You have enough credits for section improvements (3 each) but not a full rebuild (20)."
      : "A full rebuild uses 20 credits and replaces this draft when it finishes. Failed builds return their credits.";
    $("wb-add-page").disabled = !p || busy || p.siteData.pages.length >= (state.plan?.maxPages || 4);
    $("wb-remove-page").disabled = !p || busy || p.siteData.pages.length <= 1;
    $("wb-add-section").disabled = !p || busy;
    $("wb-editor-title").textContent = p ? p.name : "No website selected";
    const brief = $("wb-site-prompt");
    if (p && document.activeElement !== brief) brief.value = p.businessDescription || "";
    drawDomain();
    $("wb-device-desktop").classList.toggle("active", state.device === "desktop");
    $("wb-device-mobile").classList.toggle("active", state.device === "mobile");
    drawSaveState();
  }
  function drawEditor() {
    const project = active();
    if (project && !project.siteData.pages[state.pageIndex]) state.pageIndex = 0;
    if (project && !section()) state.sectionId = project.siteData.pages[state.pageIndex]?.sections[0]?.id || null;
    drawProjects(); drawPagePicker(); drawSections(); drawInspector(); drawContactEditor(); drawStyle(); drawPreview(); drawButtons();
    if (window.WBX) window.WBX.refresh();
  }
  function drawAll() { drawCredits(); drawPlans(); drawEditor(); }
  function selectTab(name) {
    state.tab = name;
    document.querySelectorAll(".wb-tabs [data-tab]").forEach(b => { const on = b.dataset.tab === name; b.classList.toggle("active", on); b.setAttribute("aria-selected", on ? "true" : "false"); });
    document.querySelectorAll(".wb-tab-panel").forEach(panel => { panel.hidden = panel.dataset.panel !== name; });
  }

  // ---------- Loading & build progress ----------
  async function load() {
    try {
      const data = await api();
      state.projects = data.projects || []; state.plans = data.plans || []; state.plan = data.plan;
      state.subscription = data.subscription; state.credits = data.credits; state.aiReady = data.aiReady === true; state.creditPacks = data.creditPacks || []; state.ownedDomains = data.ownedDomains || [];
      if (!state.activeId || !active()) state.activeId = state.projects[0]?.id || null;
      drawAll();
      if (data.activeJob && !state.job) {
        state.activeId = data.activeJob.projectId || state.activeId;
        startPolling({ id: data.activeJob.id, projectId: data.activeJob.projectId, progress: data.activeJob.progress, startedAt: (() => { const t = Date.parse(data.activeJob.createdAt); return t && Math.abs(Date.now() - t) < 600000 ? t : Date.now(); })() });
      } else if (!state.projects.length && new URLSearchParams(location.search).get("start") === "1") openCreate();
    } catch (e) {
      if (e.status === 401) {
        notice("Sign in to create and manage your websites. It's free to start.", "info", { label: "Sign in or create an account →", href: "/account?returnTo=" + encodeURIComponent("/website-builder?start=1") });
        $("wb-project-list").replaceChildren(make("div", "wb-empty-projects", "Sign in to see your websites."));
        $("wb-plan-grid").replaceChildren(make("div", "wb-plan-loading", "Sign in to see plans and credits."));
        $("wb-credit-count").textContent = "25 free credits"; $("wb-credit-note").textContent = "New accounts get 25 free credits — enough for a full website.";
        state.signedOut = true;
      } else notice(e.message, "error");
    }
  }
  // ---------- Build screen ----------
  // A full-screen "building" view with a live percentage. The number follows
  // real server progress (plan → each page → finish) and creeps smoothly
  // between updates, but never claims more than the build has done.
  const BUILD_MESSAGES = {
    starting: ["Getting things ready", "Saving your brief", "Warming up the designer"],
    plan: ["Reading your brief", "Planning your pages", "Choosing your brand colours", "Picking fonts that fit", "Mapping out your sections"],
    pages: ["Writing your headline", "Describing what you offer", "Answering customer questions", "Adding your contact details", "Polishing every sentence", "Laying out your sections"],
    finish: ["Placing your photos", "Checking every page", "Adding the final touches"]
  };
  const build = { open: false, minimized: false, shown: 0, stage: "starting", messageIndex: 0, messageAt: 0, timer: null, name: "" };
  const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  function buildRange() {
    const job = state.job, progress = (job && job.progress) || {};
    const stage = build.stage === "done" ? "done" : job ? (progress.stage || "plan") : "starting";
    if (stage === "done") return [100, 100];
    if (stage === "starting") return [2, 9];
    if (stage === "plan") return [10, 24];
    if (stage === "finish") return [92, 98];
    const total = Math.max(2, Number(progress.total) || 5), pages = total - 1;
    const written = Math.max(0, Math.min(pages, (Number(progress.done) || 1) - 1));
    const floor = 25 + 65 * written / pages;
    return [floor, Math.min(90, 25 + 65 * (written + 1) / pages - 1)];
  }
  function buildFrame() {
    if (!build.open) return;
    const [floor, ceiling] = buildRange();
    if (build.shown < floor) build.shown += Math.max(0.6, (floor - build.shown) * 0.18);
    else if (build.shown < ceiling) build.shown += (ceiling - build.shown) * 0.012;
    build.shown = Math.min(build.stage === "done" ? 100 : 99, build.shown);
    const pct = Math.floor(build.shown);
    const job = state.job, stage = build.stage === "done" ? "done" : job ? ((job.progress && job.progress.stage) || "plan") : "starting";
    $("wb-build-pct").textContent = String(pct);
    $("wb-build-pill-pct").textContent = pct + "%";
    const circumference = 2 * Math.PI * 52;
    $("wb-build-arc").style.strokeDashoffset = String(circumference * (1 - pct / 100));
    $("wb-build-pill-arc").style.strokeDashoffset = String(2 * Math.PI * 16 * (1 - pct / 100));
    document.querySelectorAll("#wb-build-sketch [data-at]").forEach(node => node.classList.toggle("on", pct >= Number(node.dataset.at)));
    const order = ["starting", "plan", "pages", "finish", "done"];
    document.querySelectorAll("#wb-build-steps [data-step]").forEach(li => {
      const i = order.indexOf(li.dataset.step), current = order.indexOf(stage === "starting" ? "plan" : stage);
      li.className = i < current ? "done" : i === current ? "current" : "";
    });
    if (stage !== "done") {
      const list = BUILD_MESSAGES[stage] || BUILD_MESSAGES.plan;
      if (stage !== build.stageShown) { build.stageShown = stage; build.messageIndex = 0; build.messageAt = Date.now(); }
      if (Date.now() - build.messageAt > 3200) { build.messageIndex = (build.messageIndex + 1) % list.length; build.messageAt = Date.now(); }
      const serverLabel = job && job.progress && /^Wrote /.test(job.progress.label || "") && Date.now() - build.messageAt < 1600 ? job.progress.label.replace(/^Wrote /, "Finished the ") + " page" : "";
      const text = (serverLabel || list[build.messageIndex]) + "…";
      if ($("wb-build-status").textContent !== text) $("wb-build-status").textContent = text;
    }
    const started = job ? job.startedAt : build.startedAt;
    const elapsed = Math.max(0, Math.floor((Date.now() - (started || Date.now())) / 1000));
    $("wb-build-time").textContent = Math.floor(elapsed / 60) + ":" + String(elapsed % 60).padStart(2, "0");
    if (stage !== "done") document.title = pct + "% · Building " + (build.name || "your website") + " — VerifyFlow";
  }
  function openBuild(name) {
    build.name = name || build.name || "your website";
    build.startedAt = build.open ? build.startedAt : Date.now();
    if (!build.open) { build.shown = 0; build.stage = "starting"; build.stageShown = ""; }
    build.open = true;
    $("wb-build-title").textContent = "Building " + build.name;
    $("wb-build").classList.remove("is-done", "is-failed");
    $("wb-build-done").hidden = true; $("wb-build-failed").hidden = true; $("wb-build-progress").hidden = false;
    setBuildMinimized(build.minimized);
    clearInterval(build.timer);
    build.timer = setInterval(buildFrame, reduceMotion ? 500 : 80);
    buildFrame();
  }
  function setBuildMinimized(value) {
    build.minimized = value;
    $("wb-build").hidden = !build.open || value;
    $("wb-build-pill").hidden = !build.open || !value;
    document.body.classList.toggle("wb-build-lock", build.open && !value);
    if (build.open && !value) setTimeout(() => document.querySelector(".wb-build-card").focus({ preventScroll: true }), 50);
  }
  function closeBuild() {
    build.open = false; clearInterval(build.timer);
    $("wb-build").hidden = true; $("wb-build-pill").hidden = true;
    document.body.classList.remove("wb-build-lock");
    document.title = build.originalTitle;
  }
  function buildSucceeded(project) {
    build.stage = "done"; build.shown = 100; buildFrame();
    clearInterval(build.timer);
    document.title = "✓ Website ready — VerifyFlow";
    $("wb-build").classList.add("is-done");
    $("wb-build-progress").hidden = true; $("wb-build-done").hidden = false;
    $("wb-build-done-text").textContent = (project?.siteData?.pages?.length || 0) + " pages written, styled and ready to edit.";
    setBuildMinimized(false);
    setTimeout(() => $("wb-build-open").focus({ preventScroll: true }), 60);
  }
  function buildFailed(message) {
    clearInterval(build.timer);
    if (!build.open) { notice(message, "error"); return; }
    $("wb-build").classList.add("is-failed");
    $("wb-build-progress").hidden = true; $("wb-build-failed").hidden = false;
    $("wb-build-failed-text").textContent = message;
    setBuildMinimized(false);
    document.title = build.originalTitle;
  }
  build.originalTitle = document.title;
  $("wb-build-min").addEventListener("click", () => setBuildMinimized(true));
  $("wb-build-pill").addEventListener("click", () => setBuildMinimized(false));
  $("wb-build-open").addEventListener("click", () => { closeBuild(); document.querySelector(".wb-workspace").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" }); });
  $("wb-build-close").addEventListener("click", closeBuild);
  document.addEventListener("keydown", e => { if (e.key === "Escape" && build.open && !build.minimized) { if (build.stage === "done" || !$("wb-build-failed").hidden) closeBuild(); else setBuildMinimized(true); } });

  function startPolling(job) {
    state.job = job;
    clearTimeout(pollTimer);
    const project = state.projects.find(p => p.id === job.projectId);
    openBuild(project ? project.name : "");
    drawButtons(); drawProjects();
    let failures = 0;
    const tick = async () => {
      if (!state.job) return;
      try {
        const data = await api(null, "?job=" + encodeURIComponent(job.id));
        failures = 0;
        if (data.credits) { state.credits = { ...state.credits, ...data.credits }; drawCredits(); }
        const status = data.job.status;
        if (status === "processing") {
          state.job.progress = data.job.progress || state.job.progress;
          pollTimer = setTimeout(tick, document.hidden ? 6000 : 2500);
          return;
        }
        finishJob(status, data);
      } catch (error) {
        failures += 1;
        if (error.status === 404 || failures > 20) { finishJob("failed", { job: { error: "We lost track of this build. Refresh the page to see your website." } }); return; }
        pollTimer = setTimeout(tick, Math.min(15000, 2500 * failures));
      }
    };
    pollTimer = setTimeout(tick, 1500);
  }
  function finishJob(status, data) {
    const job = state.job || { projectId: state.activeId }; state.job = null;
    clearTimeout(pollTimer);
    const project = state.projects.find(p => p.id === job.projectId);
    if (status === "completed" && project && data.siteData) {
      project.siteData = data.siteData; project.name = data.siteData.siteName || project.name;
      state.activeId = project.id; state.pageIndex = 0; state.sectionId = project.siteData.pages[0]?.sections[0]?.id || null; state.dirty = false;
      drawAll();
      notice("Your website is ready — " + project.siteData.pages.length + " pages. Click any section to edit it, then press Publish.", "success");
      if (build.open) buildSucceeded(project);
      else document.querySelector(".wb-workspace").scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      drawAll();
      buildFailed((data.job && data.job.error) || "The build did not finish. Your credits were returned; please try again.");
    }
  }

  // ---------- Creating & generating ----------
  // "Create" always means a brand-new website; "Rebuild" means a new AI draft
  // of the website that is open. They are separate buttons with separate forms.
  const atWebsiteLimit = () => state.projects.length >= Number(state.plan?.maxWebsites || 1);
  function showCreatePanel(mode, project) {
    const form = $("wb-create-form");
    form.reset();
    form.dataset.mode = mode;
    form.dataset.projectId = mode === "rebuild" && project ? project.id : "";
    if (mode === "rebuild" && project) {
      form.elements.businessName.value = project.businessName || project.name || "";
      form.elements.businessType.value = project.businessType || "";
      form.elements.description.value = project.businessDescription || "";
      form.elements.style.value = project.designStyle || "modern";
      const contact = project.siteData?.contact || {};
      ["phone", "whatsapp", "email", "address", "hours", "instagram", "facebook", "tiktok"].forEach(k => { form.elements[k].value = contact[k] || ""; });
    }
    const noPlan = !state.plan?.canBuild;
    const limited = noPlan || (mode === "create" && atWebsiteLimit());
    const limit = Number(state.plan?.maxWebsites || 1);
    $("wb-create-kicker").lastChild.textContent = mode === "rebuild" ? "REBUILD WITH AI" : "CREATE A NEW WEBSITE";
    $("wb-create-title").textContent = mode === "rebuild" ? "Rebuild “" + (project?.name || "your website") + "”" : "Tell us about your new business website";
    $("wb-create-limit").hidden = !limited;
    if (noPlan) {
      $("wb-limit-title").textContent = "Choose a plan to build your website";
      $("wb-limit-text").textContent = "Plans start from $5 a month, or get unlimited AI for 6 months for $200. Pay from your wallet — nothing renews automatically.";
      $("wb-limit-rebuild").hidden = true;
    } else if (limited) {
      $("wb-limit-rebuild").hidden = false;
      $("wb-limit-title").textContent = "Your " + (state.plan?.name || "Free") + " plan includes " + limit + " website" + (limit === 1 ? "" : "s");
      $("wb-limit-text").textContent = "You already have " + state.projects.length + ". Upgrade to create another website, or rebuild an existing one with a new brief — your credits are not used until a build starts.";
      $("wb-limit-rebuild").textContent = "Rebuild “" + ((active() || state.projects[0])?.name || "my website") + "” instead";
    }
    form.hidden = limited;
    $("wb-brief-count").textContent = String(form.elements.description.value.length);
    $("wb-create-submit").textContent = "✦ " + (mode === "rebuild" ? "Rebuild with AI" : "Build with AI") + (state.plan?.unlimited ? "" : " · 20 credits");
    $("wb-create-template").hidden = mode === "rebuild";
    if (window.WBX) window.WBX.resetCreate(mode, project);
    $("wb-create-panel").hidden = false;
    $("wb-create-panel").dataset.mode = mode;
    $("wb-create-panel").scrollIntoView({ behavior: "smooth", block: "start" });
    if (!limited) setTimeout(() => (mode === "rebuild" ? form.elements.description : form.elements.businessName).focus({ preventScroll: true }), 350);
  }
  function openCreate() {
    if (state.signedOut) { location.href = "/account?returnTo=" + encodeURIComponent("/website-builder?start=1"); return; }
    notice("", "info");
    showCreatePanel("create");
  }
  function openRebuild() {
    if (state.signedOut) { location.href = "/account?returnTo=" + encodeURIComponent("/website-builder?start=1"); return; }
    const project = active() || state.projects[0];
    if (!project) { openCreate(); return; }
    state.activeId = project.id;
    notice("", "info");
    showCreatePanel("rebuild", project);
  }
  async function runGeneration(project, brief, button) {
    if (!project || !brief.description || brief.description.trim().length < 3) { notice("Describe your business in a few words first.", "error"); return false; }
    if (credits() < GENERATION_COST) { notice("A full AI website uses 20 credits and you have " + credits() + ". Your draft is safe.", "info", { label: "Get more credits", href: "#wb-credit-packs" }); return false; }
    setBusy(button, true, "Building…");
    state.busy = true; drawButtons();
    openBuild(brief.businessName || project.name);
    try {
      const updated = await api({ action: "update_brief", projectId: project.id, businessName: brief.businessName, businessType: brief.businessType, description: brief.description, style: brief.style, contact: brief.contact || project.siteData?.contact || {}, ordering: brief.ordering });
      Object.assign(project, { name: updated.project.name, businessName: updated.project.businessName, businessType: updated.project.businessType, businessDescription: updated.project.businessDescription, designStyle: updated.project.designStyle });
      if (updated.project.siteData?.contact) project.siteData.contact = updated.project.siteData.contact;
      const data = await api({ action: "generate", projectId: project.id, idempotencyKey: newKey("wb") });
      if (data.credits) state.credits = { ...state.credits, ...data.credits };
      drawCredits();
      if (data.status === "completed" && data.siteData) { finishJob("completed", { siteData: data.siteData }); return true; }
      notice("", "info");
      build.stage = "plan";
      startPolling({ id: data.jobId, projectId: data.projectId || project.id, startedAt: Date.now(), progress: { stage: "plan", label: "Planning your pages and brand", done: 0, total: 5 } });
      return true;
    } catch (error) {
      closeBuild();
      notice(error.message || "The build could not start. No credits were used.", "error", error.status === 402 ? { label: "Get more credits", href: "#wb-credit-packs" } : null);
      return false;
    } finally { state.busy = false; setBusy(button, false); drawButtons(); }
  }
  $("wb-new-project").addEventListener("click", openCreate);
  $("wb-project-add").addEventListener("click", openCreate);
  $("wb-hero-rebuild").addEventListener("click", openRebuild);
  $("wb-toolbar-rebuild").addEventListener("click", openRebuild);
  $("wb-limit-rebuild").addEventListener("click", openRebuild);
  $("wb-close-create").addEventListener("click", () => { $("wb-create-panel").hidden = true; });
  $("wb-create-form").elements.description.addEventListener("input", e => { $("wb-brief-count").textContent = String(e.target.value.length); });
  $("wb-create-form").addEventListener("submit", async event => {
    event.preventDefault();
    const formElement = event.currentTarget, form = new FormData(formElement);
    const get = k => String(form.get(k) || "").trim();
    const useTemplate = formElement.dataset.useTemplate === "1"; delete formElement.dataset.useTemplate;
    const kind = get("kind");
    const brief = {
      businessName: get("businessName"), businessType: get("businessType") || (window.WBX ? window.WBX.kindLabel(kind) : "") || "General business", description: get("description"), style: get("style") || "modern",
      contact: { phone: get("phone"), whatsapp: get("whatsapp"), email: get("email"), address: get("address"), hours: get("hours"), instagram: get("instagram"), facebook: get("facebook"), tiktok: get("tiktok") },
      ordering: { cart: Boolean(form.get("orderCart")), whatsapp: Boolean(form.get("orderWhatsapp")), telegram: Boolean(form.get("orderTelegram")), whatsappNumber: get("whatsapp"), telegramUsername: get("telegram") }
    };
    if (!state.plan?.canBuild) { notice("Choose a plan to build your website — plans start from $5.", "info", { label: "See plans", href: "#wb-plans" }); return; }
    if (brief.businessName.length < 2 || brief.description.length < 3) { notice("Enter your business name and a few words about it.", "error"); return; }
    if (brief.ordering.whatsapp && !brief.contact.whatsapp) { notice("Add your WhatsApp number so customers can order on WhatsApp.", "error"); return; }
    if (brief.ordering.telegram && !brief.ordering.telegramUsername) { notice("Add your Telegram username so customers can order on Telegram.", "error"); return; }
    if (useTemplate) {
      const button = $("wb-create-template");
      setBusy(button, true, "Creating…");
      try {
        if (atWebsiteLimit()) throw new Error("Your plan's website limit is reached. Upgrade to create another.");
        const created = await api({ action: "create", template: kind || "agency", businessName: brief.businessName, businessType: brief.businessType, description: brief.description, style: brief.style, contact: brief.contact, ordering: brief.ordering });
        const project = created.project; state.projects.unshift(project);
        state.activeId = project.id; state.pageIndex = 0; state.sectionId = project.siteData.pages[0]?.sections[0]?.id || null;
        if (window.WBX) await window.WBX.uploadPending(project);
        $("wb-create-panel").hidden = true; formElement.reset(); drawEditor();
        notice("Your website is ready to edit. Replace the sample text and products, then press Publish.", "success");
        document.querySelector(".wb-workspace").scrollIntoView({ behavior: "smooth", block: "start" });
      } catch (error) { notice(error.message, "error", error.data?.code === "PLAN_REQUIRED" ? { label: "See plans", href: "#wb-plans" } : null); }
      finally { setBusy(button, false); }
      return;
    }
    if (credits() < GENERATION_COST) { notice("You need 20 AI credits for a full website. No credits were used.", "info", { label: "Get more credits", href: "#wb-credit-packs" }); return; }
    const button = $("wb-create-submit");
    setBusy(button, true, "Building…");
    openBuild(brief.businessName);
    try {
      const existingId = formElement.dataset.mode === "rebuild" ? (formElement.dataset.projectId || "") : "";
      if (!existingId && atWebsiteLimit()) { showCreatePanel("create"); throw new Error("Your plan's website limit is reached. Upgrade to create another, or rebuild your current website."); }
      let project = existingId ? state.projects.find(item => item.id === existingId) : null;
      if (existingId && !project) throw new Error("That website could not be found. Refresh and try again.");
      if (!project) {
        const created = await api({ action: "create", businessName: brief.businessName, businessType: brief.businessType, description: brief.description, style: brief.style, contact: brief.contact, ordering: brief.ordering });
        project = created.project; state.projects.unshift(project);
      }
      if (window.WBX) await window.WBX.uploadPending(project);
      state.activeId = project.id; state.pageIndex = 0; state.sectionId = project.siteData.pages[0]?.sections[0]?.id || null;
      $("wb-create-panel").hidden = true;
      drawEditor();
      setBusy(button, false);
      const started = await runGeneration(project, brief, button);
      if (started) { delete formElement.dataset.projectId; formElement.reset(); }
    } catch (error) { closeBuild(); notice(error.message, "error"); }
    finally { setBusy(button, false); drawEditor(); }
  });
  $("wb-generate").addEventListener("click", async () => {
    const project = active(); if (!project) return;
    const description = $("wb-site-prompt").value.trim() || project.businessDescription || "";
    if (!confirm("Rebuild this whole website from your brief? This uses 20 AI credits and replaces the current draft when it finishes.")) return;
    await runGeneration(project, { businessName: project.businessName || project.name, businessType: project.businessType || "General business", description, style: project.designStyle || "modern", contact: project.siteData.contact }, $("wb-generate"));
  });

  // ---------- Editing ----------
  $("wb-project-list").addEventListener("click", e => {
    const target = e.target.closest("[data-project-id]"); if (!target) return;
    if (state.dirty) saveDraft(false).catch(() => {});
    state.activeId = target.dataset.projectId; state.pageIndex = 0; state.sectionId = active()?.siteData.pages[0]?.sections[0]?.id || null; state.dirty = false; drawEditor();
  });
  $("wb-page-select").addEventListener("change", e => { state.pageIndex = Number(e.target.value) || 0; state.sectionId = page()?.sections[0]?.id || null; drawEditor(); });
  $("wb-page-title").addEventListener("input", e => {
    const pg = page(), p = active(); if (!pg || !p) return;
    pg.title = e.target.value.slice(0, 80);
    if (state.pageIndex > 0) {
      let slug = slugify(pg.title), n = 2; const base = slug;
      while (p.siteData.pages.some((other, i) => i !== state.pageIndex && other.slug === slug)) slug = base + "-" + n++;
      pg.slug = slug === "home" ? "home-2" : slug;
    }
    drawPagePicker(); drawPreview(); markDirty();
  });
  $("wb-add-page").addEventListener("click", () => {
    const p = active(); if (!p || p.siteData.pages.length >= (state.plan?.maxPages || 4)) return;
    const n = p.siteData.pages.length + 1;
    let slug = "page-" + n; while (p.siteData.pages.some(x => x.slug === slug)) slug += "-x";
    const id = "section-" + Date.now().toString(36);
    p.siteData.pages.push({ slug, title: "New page", description: "", sections: [{ id, type: "hero", layout: "center", eyebrow: p.siteData.siteName, heading: "New page", body: "Write a short introduction for this page.", buttonLabel: "Contact us", buttonUrl: "#contact", items: [] }] });
    state.pageIndex = p.siteData.pages.length - 1; state.sectionId = id; drawEditor(); markDirty();
    $("wb-page-title").focus(); $("wb-page-title").select();
  });
  $("wb-remove-page").addEventListener("click", () => {
    const p = active(); if (!p || p.siteData.pages.length <= 1 || !confirm("Remove the page “" + (page()?.title || "") + "”?")) return;
    p.siteData.pages.splice(state.pageIndex, 1); state.pageIndex = Math.max(0, state.pageIndex - 1); state.sectionId = page()?.sections[0]?.id || null; drawEditor(); markDirty();
  });
  $("wb-add-section").addEventListener("click", () => {
    const pg = page(); if (!pg) return;
    if (pg.sections.length >= 20) { notice("A page can have up to 20 sections.", "info"); return; }
    const id = "section-" + Date.now().toString(36);
    const index = Math.max(0, pg.sections.findIndex(s => s.id === state.sectionId)) + 1;
    pg.sections.splice(index, 0, { id, type: "services", layout: "cards", eyebrow: "What we offer", heading: "New section", body: "Write a short introduction.", buttonLabel: "", buttonUrl: "", items: [{ title: "First item", body: "Describe it in a sentence or two.", icon: "star" }, { title: "Second item", body: "Describe it in a sentence or two.", icon: "check" }, { title: "Third item", body: "Describe it in a sentence or two.", icon: "heart" }] });
    state.sectionId = id; drawEditor(); markDirty();
  });
  $("wb-section-list").addEventListener("click", e => {
    const row = e.target.closest("[data-section-id]"), button = e.target.closest("[data-action]"), pg = page();
    if (!row || !button || !pg) return;
    const index = pg.sections.findIndex(s => s.id === row.dataset.sectionId);
    const action = button.dataset.action;
    if (action === "select") { state.sectionId = row.dataset.sectionId; drawSections(); drawInspector(); drawPreview(); drawButtons(); scrollPreviewTo(state.sectionId); return; }
    if (action === "up" && index > 0) pg.sections.splice(index - 1, 0, pg.sections.splice(index, 1)[0]);
    if (action === "down" && index < pg.sections.length - 1) pg.sections.splice(index + 1, 0, pg.sections.splice(index, 1)[0]);
    if (action === "duplicate") {
      if (pg.sections.length >= 20) { notice("A page can have up to 20 sections.", "info"); return; }
      const copy = JSON.parse(JSON.stringify(pg.sections[index])); copy.id = (copy.id || "section").slice(0, 50) + "-" + Date.now().toString(36).slice(-4);
      pg.sections.splice(index + 1, 0, copy); state.sectionId = copy.id;
    }
    if (action === "delete") {
      if (pg.sections.length <= 1 || !confirm("Delete this section?")) return;
      pg.sections.splice(index, 1); state.sectionId = pg.sections[Math.min(index, pg.sections.length - 1)]?.id || null;
    }
    drawEditor(); markDirty();
  });
  function scrollPreviewTo(id) {
    const target = $("wb-preview").querySelector('[data-section-id="' + String(id).replace(/[^a-zA-Z0-9_-]/g, "") + '"]');
    if (target) target.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  $("wb-preview").addEventListener("click", e => {
    const target = e.target.closest("[data-section-id]");
    if (!target || e.target.closest("a,button,summary")) return;
    state.sectionId = target.dataset.sectionId; selectTab("section");
    drawSections(); drawInspector(); drawButtons();
    $("wb-preview").querySelectorAll(".is-selected").forEach(n => n.classList.remove("is-selected")); target.classList.add("is-selected");
    if (window.innerWidth < 1100) document.querySelector(".wb-inspector").scrollIntoView({ behavior: "smooth", block: "start" });
  });
  $("wb-inspector-fields").addEventListener("input", e => {
    const s = section(); if (!s) return;
    const key = e.target.dataset.field, itemKey = e.target.dataset.itemField;
    if (itemKey) {
      const index = Number(e.target.closest(".wb-item")?.dataset.index); if (!s.items?.[index]) return;
      s.items[index][itemKey] = e.target.value;
    } else if (key) {
      if (key === "buttonUrl" || key === "secondaryButtonUrl") s[key] = e.target.value.slice(0, 500);
      else if (key === "imageUrl") s.imageUrl = e.target.value.slice(0, 1000);
      else s[key] = e.target.value.slice(0, key === "body" || key === "quote" ? 1100 : 500);
    } else return;
    if (key === "type" || key === "layout" || key === "background") drawSections();
    if (key === "heading") drawSections();
    drawPreview(); markDirty();
  });
  $("wb-inspector-fields").addEventListener("change", e => {
    const key = e.target.dataset.field;
    const url = e.target.value.trim();
    if ((key === "buttonUrl" || key === "secondaryButtonUrl") && url && !/^(https:\/\/|mailto:|tel:|#|\/)/i.test(url)) notice("Button links must start with /, #, https://, mailto: or tel:. That link will be removed when you save.", "info");
    if (key === "imageUrl" && url && !/^(https:\/\/images\.unsplash\.com\/|media:)/i.test(url)) notice("Use “Choose a photo” to add your own pictures. Other image addresses are removed when you save.", "info");
  });
  $("wb-inspector-fields").addEventListener("click", e => {
    const button = e.target.closest("[data-action]"), s = section(); if (!button || !s) return;
    s.items = s.items || [];
    const index = Number(button.closest(".wb-item")?.dataset.index);
    const action = button.dataset.action;
    if (action === "item-add" && s.items.length < 8) s.items.push({ title: "New item", body: "", icon: "" });
    if (action === "item-delete") s.items.splice(index, 1);
    if (action === "item-up" && index > 0) s.items.splice(index - 1, 0, s.items.splice(index, 1)[0]);
    if (action === "item-down" && index < s.items.length - 1) s.items.splice(index + 1, 0, s.items.splice(index, 1)[0]);
    drawInspector(); drawPreview(); markDirty();
  });
  $("wb-contact-editor").addEventListener("input", e => {
    const p = active(), key = e.target.dataset.contact; if (!p || !key) return;
    p.siteData.contact = p.siteData.contact || {}; p.siteData.contact[key] = e.target.value;
    drawPreview(); markDirty();
  });
  $("wb-site-name").addEventListener("input", e => { const p = active(); if (!p) return; p.siteData.siteName = e.target.value; drawPreview(); markDirty(); });
  $("wb-site-tagline").addEventListener("input", e => { const p = active(); if (!p) return; p.siteData.tagline = e.target.value; drawPreview(); markDirty(); });
  $("wb-seo-title").addEventListener("input", e => { const p = active(); if (!p) return; p.siteData.seo = { ...(p.siteData.seo || {}), title: e.target.value }; markDirty(); });
  $("wb-seo-description").addEventListener("input", e => { const p = active(); if (!p) return; p.siteData.seo = { ...(p.siteData.seo || {}), description: e.target.value }; markDirty(); });
  $("wb-font-family").addEventListener("change", e => { const p = active(); if (p) { p.siteData.brand.fontFamily = e.target.value; drawPreview(); markDirty(); } });
  $("wb-primary-color").addEventListener("input", e => { const p = active(); if (p) { p.siteData.brand.primary = e.target.value; drawPreview(); markDirty(); } });
  $("wb-accent-color").addEventListener("input", e => { const p = active(); if (p) { p.siteData.brand.accent = e.target.value; drawPreview(); markDirty(); } });
  $("wb-palettes").addEventListener("click", e => {
    const b = e.target.closest(".wb-palette"), p = active(); if (!b || !p) return;
    p.siteData.brand.primary = b.dataset.primary; p.siteData.brand.accent = b.dataset.accent; drawStyle(); drawPreview(); drawProjects(); markDirty();
  });
  document.querySelector(".wb-tabs").addEventListener("click", e => { const b = e.target.closest("[data-tab]"); if (b) selectTab(b.dataset.tab); });
  $("wb-device-desktop").addEventListener("click", () => { state.device = "desktop"; drawPreview(); drawButtons(); });
  $("wb-device-mobile").addEventListener("click", () => { state.device = "mobile"; drawPreview(); drawButtons(); });

  // ---------- Saving & publishing ----------
  async function saveDraft(showMessage = true) {
    const p = active(); if (!p) return false;
    clearTimeout(autosaveTimer);
    const sent = JSON.stringify(p.siteData);
    const data = await api({ action: "save", projectId: p.id, siteData: p.siteData });
    if (JSON.stringify(p.siteData) === sent) { p.siteData = data.siteData; state.dirty = false; }
    p.updatedAt = data.updatedAt; p.name = data.siteData.siteName || p.name;
    drawProjects(); drawSaveState(); $("wb-editor-title").textContent = p.name;
    if (showMessage) notice("Draft saved.", "success");
    return true;
  }
  $("wb-save").addEventListener("click", async () => {
    try { state.busy = true; drawButtons(); await saveDraft(); drawEditor(); }
    catch (e) { notice(e.message, "error"); }
    finally { state.busy = false; drawButtons(); }
  });
  $("wb-publish").addEventListener("click", async () => {
    const p = active(); if (!p) return;
    if (!p.publishedAt && !confirm("Publish this website on a public link? You can keep editing and republish any time.")) return;
    try {
      state.busy = true; drawButtons(); await saveDraft(false);
      const data = await api({ action: "publish", projectId: p.id });
      p.publishSlug = data.publishSlug; p.publishedAt = new Date().toISOString(); drawProjects(); drawSaveState();
      notice("Your website is live." + (data.warnings && data.warnings.length ? " Note: " + data.warnings.join(" ") : ""), data.warnings && data.warnings.length ? "info" : "success", { label: "Open it ↗", href: data.url, external: true });
    } catch (e) { notice(e.message, "error", e.data?.code === "PLAN_REQUIRED" ? { label: "See plans", href: "#wb-plans" } : null); }
    finally { state.busy = false; drawButtons(); }
  });
  $("wb-upsell-close").addEventListener("click", () => {
    try { localStorage.setItem("wb-upsell-hidden-" + (active()?.id || ""), "1"); } catch {}
    $("wb-upsell").hidden = true;
  });
  $("wb-copy-link").addEventListener("click", async () => {
    const url = $("wb-live-url").href;
    try { await navigator.clipboard.writeText(url); $("wb-copy-link").textContent = "Copied ✓"; }
    catch { window.prompt("Copy your website link:", url); }
    setTimeout(() => { $("wb-copy-link").textContent = "Copy link"; }, 2000);
  });
  async function buyPlan(plan, button, term) {
    if (state.signedOut) { location.href = "/account?returnTo=" + encodeURIComponent("/website-builder#wb-plans"); return; }
    const months = term?.months || 1, label = (TERM_OPTIONS.find(t => t[0] === months) || [0, "1 month"])[1];
    const q = term?.quote || plan.quote || { kind: "buy", chargeMinor: term?.priceMinor || plan.priceMinor };
    const text = q.kind === "renew" ? "Extend " + plan.name + " by " + label + " for " + money(q.chargeMinor) + "?"
      : q.kind === "upgrade" ? "Upgrade to " + plan.name + " for " + label + " — " + money(q.chargeMinor) + " today? The unused part of your current plan is taken off."
      : "Buy " + plan.name + " for " + label + " — " + money(q.chargeMinor) + " from your VerifyFlow wallet? It does not renew automatically.";
    if (!confirm(text)) return;
    setBusy(button, true, "Activating…");
    try { const result = await api({ action: "subscribe", planCode: plan.code, months }); notice(result.message, "success"); await load(); }
    catch (e) { notice(e.message, "error", e.data?.code === "WALLET_INSUFFICIENT_FUNDS" ? { label: "Top up your wallet →", href: "/account?panel=wallet&amount=" + ((q.chargeMinor || plan.priceMinor) / 100) + "#panel-wallet" } : null); }
    finally { setBusy(button, false); drawPlans(); }
  }
  $("wb-rewrite-section").addEventListener("click", async () => {
    const p = active(), selected = section(); if (!p || !selected) return;
    const button = $("wb-rewrite-section");
    setBusy(button, true, "Improving…"); state.busy = true; drawButtons();
    try {
      if (state.dirty) await saveDraft(false);
      const data = await api({ action: "rewrite_section", projectId: p.id, sectionId: selected.id, instruction: $("wb-rewrite-instruction").value.trim(), idempotencyKey: newKey("wr") });
      Object.assign(selected, data.section);
      if (data.credits) state.credits = { ...state.credits, ...data.credits };
      $("wb-rewrite-instruction").value = "";
      drawCredits(); drawEditor();
      notice("Section improved. Review it, then save or publish.", "success");
    } catch (error) {
      notice(error.message, error.status === 402 ? "info" : "error", error.status === 402 ? { label: "Get more credits", href: "#wb-credit-packs" } : null);
    } finally { state.busy = false; setBusy(button, false); drawButtons(); }
  });
  window.addEventListener("beforeunload", e => { if (state.dirty) { e.preventDefault(); e.returnValue = ""; } });
  document.addEventListener("keydown", e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s" && active()) { e.preventDefault(); $("wb-save").click(); } });
  $("wb-create-template").addEventListener("click", () => { const f = $("wb-create-form"); f.dataset.useTemplate = "1"; f.requestSubmit(); });
  // Shared with website-builder-v2.js (store, orders, inbox, tracking, photos).
  window.WB = { state, $, make, api, notice, setBusy, markDirty, active, page, section, drawEditor, drawPreview, drawInspector, drawSections, drawStyle, saveDraft, selectTab, money, load };
  selectTab("section");
  load();
})();
