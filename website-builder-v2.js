"use strict";
// Website Builder v2 panels: website kinds, photo uploads (logo, site photos,
// style references), online store, orders, form inbox, parcel tracking,
// photo library and theme settings. Works with website-builder.js (window.WB).
(() => {
  const WB = window.WB;
  if (!WB) return;
  const { $, make, api, notice, setBusy } = WB;
  const KINDS = [
    ["", "✨", "Let AI decide"], ["store", "🛍️", "Online store"], ["restaurant", "🍲", "Restaurant & food"], ["logistics", "🚚", "Shipping & logistics"],
    ["bank", "🏦", "Bank & microfinance"], ["investment", "📈", "Investment & finance"], ["realestate", "🏠", "Real estate"], ["hotel", "🛎️", "Hotel & shortlet"],
    ["school", "🎓", "School & training"], ["clinic", "🩺", "Clinic & health"], ["salon", "💇", "Salon & beauty"], ["church", "⛪", "Church & ministry"],
    ["agency", "💻", "Agency & tech"], ["events", "🎉", "Events & weddings"], ["construction", "🏗️", "Construction"], ["law", "⚖️", "Law firm"], ["fitness", "🏋️", "Gym & fitness"]
  ];
  const CURRENCIES = ["NGN", "USD", "GHS", "KES", "ZAR", "GBP", "EUR", "CAD", "XOF", "UGX", "TZS", "RWF", "INR", "AED"];
  const SYMBOL = { NGN: "₦", USD: "$", GHS: "GH₵", KES: "KSh", ZAR: "R", GBP: "£", EUR: "€", CAD: "CA$", XOF: "CFA", UGX: "USh", TZS: "TSh", RWF: "RF", INR: "₹", AED: "AED " };
  const pending = { logo: [], photo: [], reference: [] };
  const X = { media: [], mediaFor: null, orders: null, entries: null, shipments: null, productOpen: null };
  const active = () => WB.active();
  const site = () => active()?.siteData || null;
  const store = () => {
    const s = site(); if (!s) return null;
    s.store = s.store || {};
    s.store.currency = s.store.currency || "NGN";
    s.store.products = s.store.products || [];
    s.store.ordering = s.store.ordering || { cart: true };
    s.store.checkout = s.store.checkout || { payOnDelivery: true };
    return s.store;
  };
  const fmt = (minor, cur) => (SYMBOL[cur] || "") + (Number(minor || 0) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });
  const toMinor = v => Math.max(0, Math.round(Number(String(v).replace(/[^0-9.]/g, "")) * 100) || 0);
  const toMajor = m => m ? String(Number(m) / 100) : "";
  const changed = () => { WB.drawPreview(); WB.markDirty(); };
  const el = (tag, cls, text) => make(tag, cls, text);
  function input(label, value, onInput, opts = {}) {
    const l = el("label", "wb-field" + (opts.wide ? " wide" : "")); l.append(el("span", "", label));
    const c = document.createElement(opts.multiline ? "textarea" : opts.options ? "select" : "input");
    if (opts.options) opts.options.forEach(([v, t]) => { const o = document.createElement("option"); o.value = v; o.textContent = t; c.append(o); });
    else if (!opts.multiline) c.type = opts.type || "text";
    if (opts.multiline) c.rows = opts.rows || 3;
    if (opts.placeholder) c.placeholder = opts.placeholder;
    if (opts.max) c.maxLength = opts.max;
    if (opts.inputMode) c.inputMode = opts.inputMode;
    c.value = value == null ? "" : value;
    c.addEventListener(opts.options ? "change" : "input", () => onInput(c.value, c));
    l.append(c); return l;
  }
  function toggle(label, checked, onChange, hint) {
    const l = el("label", "wb-toggle"); const c = document.createElement("input"); c.type = "checkbox"; c.checked = !!checked;
    c.addEventListener("change", () => onChange(c.checked));
    const t = el("span"); t.append(el("b", "", label)); if (hint) t.append(el("small", "", hint));
    l.append(c, t); return l;
  }
  function panelHead(title, text, actions) {
    const h = el("div", "wb-panel-head"); const t = el("div"); t.append(el("strong", "", title)); if (text) t.append(el("small", "", text));
    h.append(t); if (actions) h.append(actions); return h;
  }

  // ---------- Images: resize in the browser, upload, and read their colours ----------
  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file); const img = new Image();
      img.onload = () => { resolve(img); setTimeout(() => URL.revokeObjectURL(url), 1000); };
      img.onerror = () => reject(new Error("That file isn't an image we can read."));
      img.src = url;
    });
  }
  function draw(img, max, type, quality) {
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale)), h = Math.max(1, Math.round(img.naturalHeight * scale));
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const ctx = c.getContext("2d");
    if (type === "image/jpeg") { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h); }
    ctx.drawImage(img, 0, 0, w, h);
    return { dataUrl: c.toDataURL(type, quality), width: w, height: h, canvas: c };
  }
  // Main colours of an image (skips near-white, near-black and grey pixels).
  function colorsOf(canvas) {
    const small = document.createElement("canvas"); small.width = 48; small.height = 48;
    const ctx = small.getContext("2d"); ctx.drawImage(canvas, 0, 0, 48, 48);
    const data = ctx.getImageData(0, 0, 48, 48).data, buckets = new Map();
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      const r = data[i], g = data[i + 1], b = data[i + 2], max = Math.max(r, g, b), min = Math.min(r, g, b);
      if (max > 240 && min > 225 || max < 25 || max - min < 22) continue;
      const key = (r >> 4) + "," + (g >> 4) + "," + (b >> 4);
      const e = buckets.get(key) || { n: 0, r: 0, g: 0, b: 0 }; e.n++; e.r += r; e.g += g; e.b += b; buckets.set(key, e);
    }
    return [...buckets.values()].sort((a, b) => b.n - a.n).slice(0, 3)
      .map(e => "#" + [e.r, e.g, e.b].map(v => Math.round(v / e.n).toString(16).padStart(2, "0")).join(""));
  }
  async function prepare(file, role) {
    if (!/^image\//.test(file.type)) throw new Error(file.name + " is not an image.");
    if (file.size > 25 * 1024 * 1024) throw new Error(file.name + " is too large (25 MB max).");
    const img = await loadImage(file);
    const isLogo = role === "logo";
    const main = draw(img, isLogo ? 700 : role === "reference" ? 1400 : 1600, isLogo ? "image/png" : "image/jpeg", 0.84);
    if (main.dataUrl.length > 1900000) { const smaller = draw(img, 1100, isLogo ? "image/png" : "image/jpeg", 0.78); Object.assign(main, smaller); }
    const thumb = draw(img, 512, isLogo ? "image/png" : "image/jpeg", 0.8);
    return { image: main.dataUrl, thumb: thumb.dataUrl, width: main.width, height: main.height, colors: isLogo || role === "reference" ? colorsOf(main.canvas) : [], preview: thumb.dataUrl };
  }
  async function upload(projectId, role, prepared, caption) {
    const response = await fetch("/api/site-media", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ action: "upload", projectId, role, image: prepared.image, thumb: prepared.thumb, width: prepared.width, height: prepared.height, colors: prepared.colors, caption: caption || "" }) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok) throw new Error(data.error || "The image could not be uploaded.");
    return data.media;
  }

  // ---------- Create form: kinds and pending uploads ----------
  function drawKinds() {
    const grid = $("wb-kind-grid"); if (!grid) return;
    const form = $("wb-create-form"), current = form.elements.kind.value;
    grid.replaceChildren();
    KINDS.forEach(([k, emoji, label]) => {
      const b = el("button", "wb-kind" + (current === k ? " active" : "")); b.type = "button"; b.setAttribute("role", "radio"); b.setAttribute("aria-checked", current === k ? "true" : "false");
      b.append(el("span", "wb-kind-emoji", emoji), el("span", "", label));
      b.addEventListener("click", () => { form.elements.kind.value = k; drawKinds(); updateOrderingHint(); });
      grid.append(b);
    });
  }
  function updateOrderingHint() {
    const form = $("wb-create-form"); const k = form.elements.kind.value;
    form.querySelector(".wb-order-field").classList.toggle("is-emphasis", k === "store" || k === "restaurant");
    $("wb-create-template").disabled = !k;
    $("wb-create-template").title = k ? "" : "Pick the kind of website first";
  }
  function drawPending() {
    Object.keys(pending).forEach(role => {
      const list = document.querySelector('[data-list="' + role + '"]'); if (!list) return;
      list.replaceChildren();
      pending[role].forEach((item, i) => {
        const row = el("div", "wb-pending");
        const img = el("img"); img.src = item.prepared.preview; img.alt = ""; row.append(img);
        if (role === "photo") {
          const cap = document.createElement("input"); cap.placeholder = "Note (optional): e.g. our shop front"; cap.maxLength = 200; cap.value = item.caption || "";
          cap.addEventListener("input", () => { item.caption = cap.value; }); row.append(cap);
        } else if (item.prepared.colors.length) {
          const sw = el("span", "wb-swatches"); item.prepared.colors.forEach(c => { const d = el("i"); d.style.background = c; sw.append(d); }); row.append(sw);
        }
        const x = el("button", "wb-pending-x", "✕"); x.type = "button"; x.setAttribute("aria-label", "Remove");
        x.addEventListener("click", () => { pending[role].splice(i, 1); drawPending(); });
        row.append(x); list.append(row);
      });
    });
  }
  document.querySelectorAll("[data-upload]").forEach(inputEl => {
    inputEl.addEventListener("change", async () => {
      const role = inputEl.dataset.upload, files = [...inputEl.files]; inputEl.value = "";
      const limit = role === "logo" ? 1 : role === "reference" ? 4 : 16;
      for (const file of files) {
        try {
          const prepared = await prepare(file, role);
          if (role === "logo") pending.logo = [];
          if (pending[role].length >= limit) { notice("You can add up to " + limit + " " + (role === "reference" ? "style references" : "photos") + " here.", "info"); break; }
          pending[role].push({ prepared, caption: "" });
        } catch (e) { notice(e.message, "error"); }
      }
      drawPending();
    });
  });
  async function uploadPending(project) {
    const jobs = [];
    Object.keys(pending).forEach(role => pending[role].forEach(item => jobs.push({ role, item })));
    if (!jobs.length) return;
    let done = 0, failed = 0;
    for (const job of jobs) {
      notice("Uploading your pictures… " + (done + 1) + " of " + jobs.length, "info");
      try {
        const media = await upload(project.id, job.role, job.item.prepared, job.item.caption);
        if (job.role === "logo" && project.siteData) { project.siteData.brand = { ...project.siteData.brand, logo: media.ref }; }
        done++;
      } catch (e) { failed++; }
    }
    pending.logo = []; pending.photo = []; pending.reference = [];
    drawPending();
    if (project.siteData?.brand?.logo) await WB.saveDraft(false).catch(() => {});
    notice(failed ? failed + " picture(s) could not be uploaded; you can add them later in the Photos tab." : "", failed ? "error" : "info");
    X.mediaFor = null;
  }
  function resetCreate(mode, project) {
    const form = $("wb-create-form");
    if (mode === "create") { pending.logo = []; pending.photo = []; pending.reference = []; form.elements.kind.value = ""; }
    const k = project?.siteData?.kind;
    if (mode === "rebuild" && k && k !== "general") form.elements.kind.value = k;
    const o = project?.siteData?.store?.ordering;
    if (o) { form.elements.orderCart.checked = o.cart !== false; form.elements.orderWhatsapp.checked = !!o.whatsapp; form.elements.orderTelegram.checked = !!o.telegram; form.elements.telegram.value = o.telegramUsername || ""; }
    drawKinds(); drawPending(); updateOrderingHint();
  }

  // ---------- Photos library ----------
  async function loadMedia(force) {
    const p = active(); if (!p) return [];
    if (!force && X.mediaFor === p.id) return X.media;
    try {
      const r = await fetch("/api/site-media?project=" + encodeURIComponent(p.id), { credentials: "same-origin", headers: { Accept: "application/json" } });
      const d = await r.json(); X.media = d.ok ? d.media : []; X.mediaFor = p.id;
    } catch { X.media = []; }
    return X.media;
  }
  async function drawMedia() {
    const root = $("wb-media-panel"); if (!root) return;
    const p = active();
    root.replaceChildren();
    if (!p) { root.append(el("p", "wb-inspector-empty", "Choose a website first.")); return; }
    const bar = el("div", "wb-row");
    [["photo", "＋ Photos"], ["product", "＋ Product photos"], ["logo", "＋ Logo"], ["reference", "＋ Style reference"]].forEach(([role, label]) => {
      const l = el("label", "wb-button wb-button-light wb-small", label); const f = document.createElement("input"); f.type = "file"; f.accept = "image/*"; f.multiple = role !== "logo"; f.hidden = true;
      f.addEventListener("change", async () => {
        const files = [...f.files]; f.value = "";
        for (const file of files) {
          try { notice("Uploading " + file.name + "…", "info"); const m = await upload(p.id, role, await prepare(file, role)); if (role === "logo") { p.siteData.brand.logo = m.ref; changed(); } }
          catch (e) { notice(e.message, "error"); }
        }
        notice("Upload finished.", "success"); await loadMedia(true); drawMedia();
      });
      l.append(f); bar.append(l);
    });
    root.append(panelHead("Your photos", "Upload once, then use them anywhere. Style references are never shown on your website."), bar);
    const items = await loadMedia();
    if (!items.length) { root.append(el("p", "wb-inspector-empty", "No photos yet.")); return; }
    const grid = el("div", "wb-media-grid");
    items.forEach(m => {
      const card = el("div", "wb-media-card" + (m.role === "reference" ? " is-reference" : ""));
      const img = el("img"); img.src = m.url + "&thumb=1"; img.alt = m.aiCaption || m.caption || ""; img.loading = "lazy"; card.append(img);
      card.append(el("small", "wb-media-role", m.role === "reference" ? "Style reference · private" : m.role === "logo" ? "Logo" : m.role === "product" ? "Product" : (m.use ? "Photo · " + m.use : "Photo")));
      if (m.aiCaption) card.append(el("small", "wb-media-caption", m.aiCaption));
      const tools = el("div", "wb-media-tools");
      const s = WB.section();
      if (m.role !== "reference" && s) { const b = el("button", "", "Use in section"); b.type = "button"; b.addEventListener("click", () => { s.imageUrl = m.ref; s.imageAlt = s.imageAlt || m.aiCaption || m.caption || ""; changed(); WB.drawInspector(); notice("Photo added to the selected section.", "success"); }); tools.append(b); }
      if (m.role === "logo" || m.role === "photo") { const b = el("button", "", "Set as logo"); b.type = "button"; b.addEventListener("click", () => { p.siteData.brand.logo = m.ref; changed(); notice("Logo updated.", "success"); }); tools.append(b); }
      const del = el("button", "is-danger", "Delete"); del.type = "button";
      del.addEventListener("click", async () => {
        if (!confirm("Delete this picture? It will disappear from your website wherever it is used.")) return;
        await fetch("/api/site-media", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "delete", id: m.id }) });
        await loadMedia(true); drawMedia();
      });
      tools.append(del); card.append(tools); grid.append(card);
    });
    root.append(grid);
  }
  // Picks an uploaded photo (used by the product editor and section fields).
  async function pickPhoto(onPick) {
    const items = (await loadMedia()).filter(m => m.role !== "reference");
    const dlg = el("div", "wb-picker"); const box = el("div", "wb-picker-box");
    const close = () => dlg.remove();
    box.append(panelHead("Choose a photo", items.length ? "Tap a photo to use it." : "Upload photos in the Photos tab first."));
    const grid = el("div", "wb-media-grid");
    items.forEach(m => { const b = el("button", "wb-picker-item"); b.type = "button"; const img = el("img"); img.src = m.url + "&thumb=1"; img.alt = ""; b.append(img); b.addEventListener("click", () => { onPick(m); close(); }); grid.append(b); });
    const up = el("label", "wb-button wb-button-light", "＋ Upload new"); const f = document.createElement("input"); f.type = "file"; f.accept = "image/*"; f.hidden = true;
    f.addEventListener("change", async () => { const file = f.files[0]; if (!file) return; try { const m = await upload(active().id, "product", await prepare(file, "product")); X.mediaFor = null; onPick(m); close(); } catch (e) { notice(e.message, "error"); } });
    up.append(f);
    const cancel = el("button", "wb-button wb-button-ghost-dark", "Cancel"); cancel.type = "button"; cancel.addEventListener("click", close);
    const row = el("div", "wb-row"); row.append(up, cancel);
    box.append(grid, row); dlg.append(box); document.body.append(dlg);
    dlg.addEventListener("click", e => { if (e.target === dlg) close(); });
  }

  // ---------- Store ----------
  function drawStore() {
    const root = $("wb-store-panel"); if (!root) return;
    root.replaceChildren();
    const st = store();
    if (!st) { root.append(el("p", "wb-inspector-empty", "Choose a website first.")); return; }
    const p = active();
    const usesStore = (p.siteData.pages || []).some(pg => (pg.sections || []).some(s => ["shop", "featured", "categories"].includes(s.type)));
    if (!usesStore) {
      const box = el("div", "wb-callout");
      box.append(el("strong", "", "Turn on your online store"), el("p", "", "Adds a Shop page with search, filters, cart and checkout. Your products appear there and on any featured section."));
      const b = el("button", "wb-button wb-button-primary", "Add a Shop page"); b.type = "button";
      b.addEventListener("click", () => {
        let slug = "shop"; while (p.siteData.pages.some(x => x.slug === slug)) slug += "-2";
        p.siteData.pages.splice(Math.min(1, p.siteData.pages.length), 0, { slug, title: "Shop", description: "", sections: [{ id: "shop-" + Date.now().toString(36), type: "shop", eyebrow: "Shop", heading: "All products", body: "Search, filter and order in a few taps.", items: [] }] });
        WB.drawEditor(); WB.markDirty();
      });
      box.append(b); root.append(box);
    }
    // Ordering
    const o = st.ordering, c = st.checkout;
    root.append(panelHead("How customers order", "Turn on one or more."));
    root.append(
      toggle("Cart & checkout on the website", o.cart !== false, v => { o.cart = v; changed(); drawStore(); }, "Orders arrive in the Orders tab and by email"),
      toggle("Order on WhatsApp", !!o.whatsapp, v => { o.whatsapp = v; if (v && !o.whatsappNumber) o.whatsappNumber = p.siteData.contact?.whatsapp || ""; changed(); drawStore(); }, "Opens a WhatsApp chat with the order written out"));
    if (o.whatsapp) root.append(input("WhatsApp number for orders", o.whatsappNumber, v => { o.whatsappNumber = v; changed(); }, { placeholder: "+234 803 000 0000", inputMode: "tel" }));
    root.append(toggle("Order on Telegram", !!o.telegram, v => { o.telegram = v; changed(); drawStore(); }, "The order is copied and your Telegram opens"));
    if (o.telegram) root.append(input("Telegram username", o.telegramUsername, v => { o.telegramUsername = v.replace(/^@/, ""); changed(); }, { placeholder: "yourbusiness" }));
    // Checkout
    const pay = el("details", "wb-more"); pay.open = o.cart !== false;
    pay.append(el("summary", "", "Payment & delivery"));
    pay.append(
      input("Currency", st.currency, v => { st.currency = v; changed(); drawStore(); }, { options: CURRENCIES.map(x => [x, x + " " + (SYMBOL[x] || "")]) }),
      toggle("Pay on delivery", c.payOnDelivery !== false, v => { c.payOnDelivery = v; changed(); }),
      toggle("Bank transfer", !!c.bankTransfer, v => { c.bankTransfer = v; changed(); drawStore(); }, "Customers see your account details after ordering"));
    if (c.bankTransfer) pay.append(input("Bank name", c.bankName, v => { c.bankName = v; changed(); }), input("Account name", c.accountName, v => { c.accountName = v; changed(); }), input("Account number", c.accountNumber, v => { c.accountNumber = v; changed(); }, { inputMode: "numeric" }));
    pay.append(input("Your payment link (Paystack, Flutterwave…) — optional", c.paymentLink, v => { c.paymentLink = v.trim(); changed(); }, { placeholder: "https://paystack.com/pay/yourstore" }));
    if (c.paymentLink) pay.append(input("Payment button text", c.paymentLinkLabel, v => { c.paymentLinkLabel = v; changed(); }, { placeholder: "Pay online" }));
    pay.append(
      input("Delivery fee (" + st.currency + ")", toMajor(c.deliveryFee), v => { c.deliveryFee = toMinor(v); changed(); }, { inputMode: "decimal", placeholder: "0" }),
      input("Free delivery for orders over (" + st.currency + ")", toMajor(c.freeDeliveryOver), v => { c.freeDeliveryOver = toMinor(v); changed(); }, { inputMode: "decimal", placeholder: "Leave empty for none" }),
      toggle("Customers can pick up", !!c.pickup, v => { c.pickup = v; changed(); drawStore(); }));
    if (c.pickup) pay.append(input("Pickup address", c.pickupAddress, v => { c.pickupAddress = v; changed(); }));
    pay.append(input("Note shown at checkout", c.note, v => { c.note = v; changed(); }, { placeholder: "e.g. Delivery in Lagos within 24 hours" }));
    root.append(pay);
    // Products
    const add = el("button", "wb-button wb-button-primary wb-small", "＋ Add product"); add.type = "button";
    add.addEventListener("click", () => {
      const id = "p-" + Date.now().toString(36);
      st.products.unshift({ id, name: "New product", price: 0, compareAt: 0, category: "", description: "", images: [], options: [], stock: null, featured: false, sample: false, badge: "" });
      X.productOpen = id; changed(); drawStore();
    });
    const samples = st.products.filter(x => x.sample).length;
    root.append(panelHead("Products (" + st.products.length + ")", samples ? samples + " sample product" + (samples === 1 ? "" : "s") + " — replace or delete before you publish." : "Tap a product to edit it.", add));
    if (samples) {
      const clear = el("button", "wb-link-danger", "Delete all sample products"); clear.type = "button";
      clear.addEventListener("click", () => { if (!confirm("Delete all " + samples + " sample products?")) return; st.products = st.products.filter(x => !x.sample); changed(); drawStore(); });
      root.append(clear);
    }
    const list = el("div", "wb-products");
    st.products.forEach((prod, index) => list.append(productRow(prod, index, st)));
    root.append(list);
  }
  function productRow(prod, index, st) {
    const row = el("div", "wb-product" + (X.productOpen === prod.id ? " open" : ""));
    const head = el("button", "wb-product-head"); head.type = "button";
    const thumb = el("span", "wb-product-thumb");
    const first = prod.images?.[0];
    if (first) { const img = el("img"); img.src = /^media:/.test(first) ? "/api/site-media?id=" + first.slice(6) + "&thumb=1" : first.replace(/w=\d+/, "w=160"); img.alt = ""; thumb.append(img); }
    else thumb.textContent = (prod.name || "?").charAt(0);
    const txt = el("span", "wb-product-text"); txt.append(el("strong", "", prod.name || "Untitled"), el("small", "", fmt(prod.price, st.currency) + (prod.category ? " · " + prod.category : "") + (prod.stock === 0 ? " · sold out" : "")));
    head.append(thumb, txt);
    if (prod.sample) head.append(el("span", "wb-sample", "Sample"));
    if (prod.featured) head.append(el("span", "wb-featured", "★"));
    head.addEventListener("click", () => { X.productOpen = X.productOpen === prod.id ? null : prod.id; drawStore(); });
    row.append(head);
    if (X.productOpen !== prod.id) return row;
    const real = () => { if (prod.sample) { prod.sample = false; } };
    const body = el("div", "wb-product-body");
    body.append(
      input("Name", prod.name, v => { prod.name = v; real(); changed(); }, { max: 120 }),
      input("Price (" + st.currency + ")", toMajor(prod.price), v => { prod.price = toMinor(v); real(); changed(); }, { inputMode: "decimal" }),
      input("Old price (shows a sale)", toMajor(prod.compareAt), v => { prod.compareAt = toMinor(v); changed(); }, { inputMode: "decimal", placeholder: "Optional" }),
      input("Category", prod.category, v => { prod.category = v; changed(); }, { placeholder: "e.g. Shoes" }),
      input("Description", prod.description, v => { prod.description = v; real(); changed(); }, { multiline: true, wide: true }),
      input("Stock", prod.stock === null || prod.stock === undefined ? "" : String(prod.stock), v => { prod.stock = v === "" ? null : Math.max(0, Math.floor(Number(v) || 0)); changed(); }, { inputMode: "numeric", placeholder: "Leave empty if unlimited" }),
      input("Badge", prod.badge, v => { prod.badge = v; changed(); }, { placeholder: "New, Bestseller, Sale…", max: 24 }));
    // Options
    const opts = el("div", "wb-options"); opts.append(el("span", "wb-label", "Options customers choose (size, colour…)"));
    (prod.options || []).forEach((opt, i) => {
      const r = el("div", "wb-option-row");
      r.append(input("Option", opt.name, v => { opt.name = v; changed(); }, { placeholder: "Size" }), input("Choices (comma separated)", (opt.values || []).join(", "), v => { opt.values = v.split(",").map(x => x.trim()).filter(Boolean); changed(); }, { placeholder: "S, M, L" }));
      const x = el("button", "wb-pending-x", "✕"); x.type = "button"; x.addEventListener("click", () => { prod.options.splice(i, 1); changed(); drawStore(); }); r.append(x);
      opts.append(r);
    });
    if ((prod.options || []).length < 3) { const b = el("button", "wb-link", "＋ Add option"); b.type = "button"; b.addEventListener("click", () => { prod.options = prod.options || []; prod.options.push({ name: "", values: [] }); drawStore(); }); opts.append(b); }
    body.append(opts);
    // Images
    const imgs = el("div", "wb-product-images"); imgs.append(el("span", "wb-label", "Photos"));
    const strip = el("div", "wb-image-strip");
    (prod.images || []).forEach((ref, i) => {
      const t = el("span", "wb-image-chip"); const img = el("img"); img.src = /^media:/.test(ref) ? "/api/site-media?id=" + ref.slice(6) + "&thumb=1" : ref.replace(/w=\d+/, "w=160"); img.alt = ""; t.append(img);
      const x = el("button", "", "✕"); x.type = "button"; x.setAttribute("aria-label", "Remove photo"); x.addEventListener("click", () => { prod.images.splice(i, 1); changed(); drawStore(); }); t.append(x);
      strip.append(t);
    });
    if ((prod.images || []).length < 6) { const b = el("button", "wb-image-add", "＋"); b.type = "button"; b.setAttribute("aria-label", "Add photo"); b.addEventListener("click", () => pickPhoto(m => { prod.images = (prod.images || []).filter(x => !/^https:\/\/images\.unsplash/.test(x) || !prod.sample).concat(m.ref).slice(0, 6); real(); changed(); drawStore(); })); strip.append(b); }
    imgs.append(strip); body.append(imgs);
    body.append(toggle("Featured (shows in best sellers)", !!prod.featured, v => { prod.featured = v; changed(); drawStore(); }));
    const tools = el("div", "wb-row");
    const up = el("button", "wb-button wb-button-light wb-small", "↑"); up.type = "button"; up.disabled = index === 0; up.addEventListener("click", () => { st.products.splice(index - 1, 0, st.products.splice(index, 1)[0]); changed(); drawStore(); });
    const dup = el("button", "wb-button wb-button-light wb-small", "Duplicate"); dup.type = "button"; dup.addEventListener("click", () => { const copy = JSON.parse(JSON.stringify(prod)); copy.id = "p-" + Date.now().toString(36); copy.name += " (copy)"; st.products.splice(index + 1, 0, copy); X.productOpen = copy.id; changed(); drawStore(); });
    const del = el("button", "wb-button wb-button-ghost-dark wb-small", "Delete"); del.type = "button"; del.addEventListener("click", () => { if (!confirm("Delete “" + prod.name + "”?")) return; st.products.splice(index, 1); changed(); drawStore(); });
    tools.append(up, dup, del); body.append(tools);
    row.append(body);
    return row;
  }

  // ---------- Orders ----------
  const ORDER_STATUSES = [["new", "New"], ["confirmed", "Confirmed"], ["paid", "Paid"], ["shipped", "Shipped"], ["delivered", "Delivered"], ["cancelled", "Cancelled"]];
  async function drawOrders(force) {
    const root = $("wb-orders-panel"); if (!root) return;
    const p = active(); root.replaceChildren();
    if (!p) { root.append(el("p", "wb-inspector-empty", "Choose a website first.")); return; }
    const refresh = el("button", "wb-button wb-button-light wb-small", "↻ Refresh"); refresh.type = "button"; refresh.addEventListener("click", () => drawOrders(true));
    root.append(panelHead("Orders", "Orders placed on your published website, including WhatsApp and Telegram orders started from it.", refresh));
    if (force || !X.orders || X.orders.projectId !== p.id) {
      root.append(el("p", "wb-inspector-empty", "Loading…"));
      try { const d = await api({ action: "orders", projectId: p.id }); X.orders = { projectId: p.id, list: d.orders }; } catch (e) { root.lastChild.textContent = e.message; return; }
      root.lastChild.remove();
    }
    const list = X.orders.list;
    $("wb-orders-dot").hidden = !list.some(o => o.status === "new");
    if (!list.length) { root.append(el("p", "wb-inspector-empty", "No orders yet. Publish your website and share the link — orders will appear here.")); return; }
    list.forEach(o => {
      const card = el("details", "wb-order" + (o.status === "new" ? " is-new" : ""));
      const sum = el("summary");
      sum.append(el("strong", "", "#" + o.number), el("span", "", o.customer?.name || ""), el("b", "", fmt(o.total, o.currency)), el("small", "wb-status is-" + o.status, (ORDER_STATUSES.find(s => s[0] === o.status) || [0, o.status])[1]));
      card.append(sum);
      const body = el("div", "wb-order-body");
      body.append(el("small", "", new Date(o.createdAt).toLocaleString() + " · " + (o.channel === "website" ? "Website checkout" : o.channel) + " · " + String(o.paymentMethod || "").replace(/_/g, " ")));
      (o.items || []).forEach(i => body.append(el("p", "", i.qty + " × " + i.name + (Object.keys(i.options || {}).length ? " (" + Object.entries(i.options).map(([k, v]) => k + ": " + v).join(", ") + ")" : "") + " — " + fmt(i.lineMinor, o.currency))));
      if (o.delivery) body.append(el("p", "", "Delivery: " + fmt(o.delivery, o.currency)));
      const c = o.customer || {};
      const who = el("div", "wb-order-customer");
      who.append(el("span", "", c.phone || ""));
      if (c.email) who.append(el("span", "", c.email));
      who.append(el("span", "", c.pickup ? "Pickup" : c.address || ""));
      body.append(who);
      if (o.note) body.append(el("p", "wb-note", "Note: " + o.note));
      const actions = el("div", "wb-row");
      const status = document.createElement("select"); ORDER_STATUSES.forEach(([v, t]) => { const op = document.createElement("option"); op.value = v; op.textContent = t; status.append(op); }); status.value = o.status;
      status.addEventListener("change", async () => { try { await api({ action: "order_status", projectId: p.id, orderId: o.id, status: status.value }); o.status = status.value; drawOrders(); } catch (e) { notice(e.message, "error"); } });
      actions.append(status);
      if (c.phone) { const wa = el("a", "wb-button wb-button-light wb-small", "WhatsApp customer"); wa.href = "https://wa.me/" + String(c.phone).replace(/[^0-9]/g, "").replace(/^0/, "234") + "?text=" + encodeURIComponent("Hello " + (c.name || "") + ", thank you for your order #" + o.number + " from " + p.name + "."); wa.target = "_blank"; wa.rel = "noopener"; actions.append(wa); }
      body.append(actions); card.append(body); root.append(card);
    });
  }

  // ---------- Inbox (forms) ----------
  const KIND_LABEL = { contact: "Message", quote: "Quote request", booking: "Booking", application: "Application", newsletter: "Newsletter", reservation: "Reservation" };
  async function drawInbox(force) {
    const root = $("wb-inbox-panel"); if (!root) return;
    const p = active(); root.replaceChildren();
    if (!p) { root.append(el("p", "wb-inspector-empty", "Choose a website first.")); return; }
    const refresh = el("button", "wb-button wb-button-light wb-small", "↻ Refresh"); refresh.type = "button"; refresh.addEventListener("click", () => drawInbox(true));
    root.append(panelHead("Inbox", "Messages, bookings, quote requests and applications sent from your website's forms.", refresh));
    if (force || !X.entries || X.entries.projectId !== p.id) {
      try { const d = await api({ action: "entries", projectId: p.id }); X.entries = { projectId: p.id, list: d.entries }; } catch (e) { root.append(el("p", "wb-inspector-empty", e.message)); return; }
    }
    const list = X.entries.list;
    $("wb-inbox-dot").hidden = !list.some(x => x.status === "new");
    if (!list.length) { root.append(el("p", "wb-inspector-empty", "Nothing yet. Add a form section to your website and messages will arrive here (and by email).")); return; }
    list.forEach(entry => {
      const card = el("details", "wb-order" + (entry.status === "new" ? " is-new" : ""));
      const sum = el("summary"); const first = Object.values(entry.data || {})[0] || "";
      sum.append(el("strong", "", KIND_LABEL[entry.kind] || entry.kind), el("span", "", String(first).slice(0, 40)), el("small", "", new Date(entry.createdAt).toLocaleDateString()));
      card.append(sum);
      const body = el("div", "wb-order-body");
      Object.entries(entry.data || {}).forEach(([k, v]) => { const r = el("p"); r.append(el("b", "", k + ": "), document.createTextNode(String(v))); body.append(r); });
      const actions = el("div", "wb-row");
      ["read", "done"].forEach(s => { const b = el("button", "wb-button wb-button-light wb-small", s === "read" ? "Mark read" : "Mark done"); b.type = "button"; b.disabled = entry.status === s; b.addEventListener("click", async () => { await api({ action: "entry_status", projectId: p.id, entryId: entry.id, status: s }); entry.status = s; drawInbox(); }); actions.append(b); });
      body.append(actions); card.append(body);
      card.addEventListener("toggle", () => { if (card.open && entry.status === "new") api({ action: "entry_status", projectId: p.id, entryId: entry.id, status: "read" }).then(() => { entry.status = "read"; $("wb-inbox-dot").hidden = !list.some(x => x.status === "new"); }).catch(() => {}); });
      root.append(card);
    });
  }

  // ---------- Parcel tracking ----------
  const SHIP = [["received", "Received"], ["in_transit", "In transit"], ["arrived", "Arrived at destination"], ["out_for_delivery", "Out for delivery"], ["delivered", "Delivered"], ["on_hold", "On hold"], ["returned", "Returned"]];
  async function drawShipments(force) {
    const root = $("wb-shipments-panel"); if (!root) return;
    const p = active(); root.replaceChildren();
    if (!p) { root.append(el("p", "wb-inspector-empty", "Choose a website first.")); return; }
    root.append(panelHead("Parcel tracking", "Add a shipment and give the customer its tracking number. Update the status as it moves — customers see it in the tracking box on your website."));
    const hasBox = (p.siteData.pages || []).some(pg => (pg.sections || []).some(s => s.type === "tracking"));
    if (!hasBox) {
      const b = el("button", "wb-button wb-button-light wb-small", "＋ Add a tracking box to the home page"); b.type = "button";
      b.addEventListener("click", () => { p.siteData.pages[0].sections.splice(1, 0, { id: "tracking-" + Date.now().toString(36), type: "tracking", eyebrow: "Track", heading: "Where is my shipment?", body: "Enter your tracking number to see the latest update.", items: [] }); WB.drawEditor(); WB.markDirty(); });
      root.append(b);
    }
    const form = el("form", "wb-ship-form");
    const f = {};
    [["trackingNumber", "Tracking number (leave empty to create one)"], ["origin", "From"], ["destination", "To"], ["service", "Service (e.g. Air freight)"]].forEach(([k, label]) => { const l = input(label, "", v => { f[k] = v; }); form.append(l); });
    const eta = input("Estimated delivery", "", v => { f.eta = v; }, { type: "date" }); form.append(eta);
    const submit = el("button", "wb-button wb-button-primary wb-small", "＋ Create shipment"); submit.type = "submit"; form.append(submit);
    form.addEventListener("submit", async e => {
      e.preventDefault(); setBusy(submit, true, "Creating…");
      try { const d = await api({ action: "shipment_save", projectId: p.id, ...f, status: "received" }); notice("Shipment " + d.trackingNumber + " created. Share this tracking number with your customer.", "success"); drawShipments(true); }
      catch (err) { notice(err.message, "error"); } finally { setBusy(submit, false); }
    });
    root.append(form);
    if (force || !X.shipments || X.shipments.projectId !== p.id) {
      try { const d = await api({ action: "shipments", projectId: p.id }); X.shipments = { projectId: p.id, list: d.shipments }; } catch (e) { root.append(el("p", "wb-inspector-empty", e.message)); return; }
    }
    X.shipments.list.forEach(sh => {
      const card = el("details", "wb-order");
      const sum = el("summary"); sum.append(el("strong", "", sh.trackingNumber), el("span", "", [sh.origin, sh.destination].filter(Boolean).join(" → ")), el("small", "wb-status is-" + sh.status, (SHIP.find(x => x[0] === sh.status) || [0, sh.status])[1]));
      card.append(sum);
      const body = el("div", "wb-order-body");
      (sh.events || []).slice().reverse().forEach(ev => body.append(el("p", "", new Date(ev.at).toLocaleString() + " — " + ((SHIP.find(x => x[0] === ev.status) || [0, ev.status])[1]) + (ev.location ? " · " + ev.location : "") + (ev.note ? " · " + ev.note : ""))));
      const up = { status: sh.status, location: "", note: "" };
      const statusSel = input("New status", sh.status, v => { up.status = v; }, { options: SHIP });
      const loc = input("Location (optional)", "", v => { up.location = v; });
      const note = input("Note (optional)", "", v => { up.note = v; });
      const save = el("button", "wb-button wb-button-primary wb-small", "Add update"); save.type = "button";
      save.addEventListener("click", async () => { try { await api({ action: "shipment_save", projectId: p.id, id: sh.id, origin: sh.origin, destination: sh.destination, service: sh.service, eta: sh.eta ? String(sh.eta).slice(0, 10) : "", ...up }); notice("Tracking updated.", "success"); drawShipments(true); } catch (e) { notice(e.message, "error"); } });
      const del = el("button", "wb-button wb-button-ghost-dark wb-small", "Delete"); del.type = "button";
      del.addEventListener("click", async () => { if (!confirm("Delete shipment " + sh.trackingNumber + "?")) return; await api({ action: "shipment_delete", projectId: p.id, id: sh.id }); drawShipments(true); });
      const row = el("div", "wb-row"); row.append(save, del);
      body.append(statusSel, loc, note, row); card.append(body); root.append(card);
    });
  }

  // ---------- Style extras (theme, logo, announcement) ----------
  function drawTheme() {
    const root = $("wb-theme-extra"); if (!root) return;
    const s = site(); root.replaceChildren(); if (!s) return;
    s.theme = s.theme || {}; s.announcement = s.announcement || {};
    root.append(
      input("Look", s.theme.preset || "modern", v => { s.theme.preset = v; changed(); }, { options: [["modern", "Modern"], ["luxe", "Luxe (dark & gold)"], ["tech", "Tech (dark & glowing)"], ["corporate", "Corporate"], ["fresh", "Fresh & friendly"], ["bold", "Bold"], ["minimal", "Minimal"], ["editorial", "Editorial"]] }),
      input("Corners", s.theme.radius || "soft", v => { s.theme.radius = v; changed(); }, { options: [["sharp", "Sharp"], ["soft", "Soft"], ["round", "Round"]] }),
      input("Main banner style", s.theme.heroStyle || "auto", v => { s.theme.heroStyle = v; changed(); }, { options: [["auto", "Automatic"], ["split", "Text + photo"], ["overlay", "Full photo"], ["center", "Centred"], ["editorial", "Big headline"]] }),
      input("Top bar message (optional)", s.announcement.text, v => { s.announcement.text = v; changed(); }, { placeholder: "e.g. Free delivery in Lagos this week", max: 140 }));
    const logoRow = el("div", "wb-logo-row");
    if (s.brand?.logo) { const img = el("img"); img.src = "/api/site-media?id=" + String(s.brand.logo).slice(6) + "&thumb=1"; img.alt = "Logo"; logoRow.append(img); }
    const up = el("label", "wb-button wb-button-light wb-small", s.brand?.logo ? "Change logo" : "＋ Upload logo"); const fileIn = document.createElement("input"); fileIn.type = "file"; fileIn.accept = "image/*"; fileIn.hidden = true;
    fileIn.addEventListener("change", async () => { const file = fileIn.files[0]; if (!file) return; try { const prepared = await prepare(file, "logo"); const m = await upload(active().id, "logo", prepared); s.brand.logo = m.ref; if (prepared.colors[0] && confirm("Use your logo's colours for the website?")) { s.brand.primary = prepared.colors[0]; if (prepared.colors[1]) s.brand.accent = prepared.colors[1]; WB.drawStyle(); } X.mediaFor = null; changed(); drawTheme(); } catch (e) { notice(e.message, "error"); } });
    up.append(fileIn); logoRow.append(up);
    if (s.brand?.logo) { const rm = el("button", "wb-link-danger", "Remove"); rm.type = "button"; rm.addEventListener("click", () => { s.brand.logo = ""; changed(); drawTheme(); }); logoRow.append(rm); }
    root.append(el("span", "wb-label", "Logo"), logoRow);
  }

  // ---------- Extra fields for the selected section ----------
  function sectionExtras() {
    const root = $("wb-inspector-fields"); const s = WB.section();
    if (!root || !s || root.querySelector(".wb-extras")) return;
    const box = el("div", "wb-extras");
    const pick = el("button", "wb-button wb-button-light wb-small", s.imageUrl ? "Change photo" : "＋ Choose a photo"); pick.type = "button";
    pick.addEventListener("click", () => pickPhoto(m => { s.imageUrl = m.ref; s.imageAlt = s.imageAlt || m.aiCaption || m.caption || ""; changed(); WB.drawInspector(); }));
    box.append(pick);
    if (s.type === "form") {
      box.append(input("Form type", s.formKind || "contact", v => { s.formKind = v; s.fields = []; changed(); }, { options: [["contact", "Contact / enquiry"], ["quote", "Quote request"], ["booking", "Booking / appointment"], ["reservation", "Table / room reservation"], ["application", "Application"], ["newsletter", "Newsletter sign-up"]] }));
      box.append(el("small", "wb-hint", "Messages arrive in the Inbox tab and by email. For safety, forms can't ask for passwords, PINs, codes or card numbers."));
    }
    if (s.type === "calculator") {
      box.append(input("Calculator", s.calcKind || "loan", v => { s.calcKind = v; changed(); }, { options: [["loan", "Loan repayments"], ["savings", "Savings growth"], ["investment", "Investment illustration"]] }),
        input("Default rate (% a year)", s.rate || "", v => { s.rate = Number(v) || 0; changed(); }, { inputMode: "decimal" }));
    }
    if (s.type === "map") box.append(input("Address to show on the map", s.mapQuery || site()?.contact?.address || "", v => { s.mapQuery = v; changed(); }));
    if (s.type === "video") box.append(input("YouTube link", s.videoId ? "https://youtu.be/" + s.videoId : "", v => { const m = v.match(/(?:v=|youtu\.be\/|embed\/|shorts\/)([A-Za-z0-9_-]{11})/); s.videoId = m ? m[1] : ""; changed(); }));
    if (s.type === "shop" || s.type === "featured") {
      const cats = [...new Set((store()?.products || []).map(x => x.category).filter(Boolean))];
      box.append(input("Only show category", s.category || "", v => { s.category = v; changed(); }, { options: [["", "All categories"]].concat(cats.map(c => [c, c])) }));
      if (s.type === "featured") box.append(input("How many products", String(s.limit || 8), v => { s.limit = Math.max(1, Math.min(48, Number(v) || 8)); changed(); }, { inputMode: "numeric" }));
      const go = el("button", "wb-link", "Manage products →"); go.type = "button"; go.addEventListener("click", () => document.querySelector('[data-tab="store"]').click()); box.append(go);
    }
    if (s.type === "tracking") { const go = el("button", "wb-link", "Add shipments →"); go.type = "button"; go.addEventListener("click", () => document.querySelector('[data-tab="shipments"]').click()); box.append(go); }
    root.prepend(box);
  }
  new MutationObserver(() => sectionExtras()).observe($("wb-inspector-fields"), { childList: true });

  // Panels draw when their tab opens.
  document.querySelector(".wb-tabs").addEventListener("click", e => {
    const b = e.target.closest("[data-tab]"); if (!b) return;
    const t = b.dataset.tab;
    if (t === "store") drawStore(); if (t === "orders") drawOrders(); if (t === "inbox") drawInbox(); if (t === "shipments") drawShipments(); if (t === "media") drawMedia(); if (t === "style") drawTheme();
  });
  let lastId = null;
  function refresh() {
    const p = active();
    if (p && p.id !== lastId) { lastId = p.id; X.orders = X.entries = X.shipments = null; X.mediaFor = null; X.productOpen = null;
      api({ action: "orders", projectId: p.id }).then(d => { X.orders = { projectId: p.id, list: d.orders }; $("wb-orders-dot").hidden = !d.orders.some(o => o.status === "new"); }).catch(() => {});
      api({ action: "entries", projectId: p.id }).then(d => { X.entries = { projectId: p.id, list: d.entries }; $("wb-inbox-dot").hidden = !d.entries.some(o => o.status === "new"); }).catch(() => {});
    }
    const tab = WB.state.tab;
    if (tab === "store") drawStore(); if (tab === "style") drawTheme();
    sectionExtras();
  }
  if (location.hash === "#orders" || location.hash === "#inbox") setTimeout(() => { const b = document.querySelector('[data-tab="' + location.hash.slice(1) + '"]'); if (b) { b.click(); b.scrollIntoView({ block: "center" }); } }, 1200);
  window.WBX = { refresh, resetCreate, uploadPending, kindLabel: k => (KINDS.find(x => x[0] === k) || [])[2] || "" };
  drawKinds(); updateOrderingHint();
})();
