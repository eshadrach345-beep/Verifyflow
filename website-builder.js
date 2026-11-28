"use strict";
(() => {
  const $ = id => document.getElementById(id);
  const state = { projects: [], plans: [], plan: null, subscription: null, credits: null, aiReady: false, activeId: null, pageIndex: 0, sectionId: null, device: "desktop", busy: false };
  const make = (tag, cls, text) => { const node = document.createElement(tag); if (cls) node.className = cls; if (text !== undefined) node.textContent = text; return node; };
  const active = () => state.projects.find(p => p.id === state.activeId) || null;
  const page = () => active()?.siteData?.pages?.[state.pageIndex] || null;
  const section = () => page()?.sections?.find(s => s.id === state.sectionId) || null;
  const money = cents => "$" + (Number(cents || 0) / 100).toFixed(2);
  function notice(text, type = "success") {
    const box = $("wb-message"); box.hidden = !text; box.className = "wb-message " + type; box.textContent = text || "";
  }
  async function api(action, body) {
    const options = { credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } };
    if (body) { options.method = "POST"; options.headers["Content-Type"] = "application/json"; options.body = JSON.stringify(body); }
    const response = await fetch("/api/website-builder", { ...options, method: options.method || "GET" });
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
  function drawCredits() {
    const c = state.credits || { totalRemaining: 0, freeRemaining: 0, paidRemaining: 0 };
    $("wb-credit-count").textContent = Number(c.totalRemaining).toLocaleString() + " credits";
    $("wb-credit-meter").style.width = Math.min(100, Number(c.totalRemaining) / Math.max(25, state.plan?.monthlyCredits || 25) * 100) + "%";
    $("wb-credit-note").textContent = c.totalRemaining <= 0
      ? "Your AI credits are used up. Your website remains saved; you can keep editing, saving and publishing manually, or upgrade to continue AI generation."
      : Number(c.freeRemaining) + " free + " + Number(c.paidRemaining) + " plan credits. A full AI build uses 20 credits; a section improvement uses 3.";
    $("wb-current-plan").textContent = state.plan?.name || "Free";
    const end = state.subscription?.endsAt ? new Date(state.subscription.endsAt) : null;
    $("wb-plan-expiry").textContent = state.subscription?.status === "active" && end
      ? "Access until " + end.toLocaleDateString() + " · renew manually"
      : "Free access · no payment required";
    if (Number(c.totalRemaining) <= 5 && Number(c.totalRemaining) > 0) $("wb-credit-note").textContent += " You are running low—choose a plan before your next AI build.";
  }
  function drawProjects() {
    const root = $("wb-project-list"); root.replaceChildren();
    if (!state.projects.length) { root.append(make("div", "wb-empty-projects", "No websites yet. Create your first website to get started.")); return; }
    state.projects.forEach(p => {
      const b = make("button", "wb-project-item" + (p.id === state.activeId ? " active" : ""));
      b.type = "button"; b.dataset.projectId = p.id;
      b.append(make("strong", "", p.name), make("small", "", p.publishedAt ? "Published · open to edit" : "Saved draft"));
      root.append(b);
    });
  }
  function drawPlans() {
    const root = $("wb-plan-grid"); root.replaceChildren();
    state.plans.forEach(p => {
      const card = make("article", "wb-plan-card" + (p.code === "business" ? " featured" : ""));
      if (p.code === "business") card.append(make("div", "wb-plan-label", "MAXIMUM POWER"));
      else if (p.code === "pro") card.append(make("div", "wb-plan-label", "MOST POPULAR"));
      else card.append(make("div", "wb-plan-label", p.code === "free" ? "GET STARTED" : "GROW YOUR SITE"));
      card.append(make("h3", "", p.name));
      const price = make("div", "wb-plan-price", p.priceMinor ? money(p.priceMinor) : "$0");
      price.append(make("small", "", p.periodDays ? "/ 30 days" : "/ forever")); card.append(price);
      card.append(make("p", "wb-plan-description", Number(p.monthlyCredits).toLocaleString() + " AI credits · up to " + p.maxWebsites + " website" + (p.maxWebsites === 1 ? "" : "s")));
      const ul = make("ul"); (p.features || []).forEach(f => ul.append(make("li", "", f))); card.append(ul);
      const button = make("button", "wb-button " + (p.code === "business" ? "wb-button-primary" : "wb-button-light"));
      button.type = "button";
      const isActive = state.subscription?.status === "active";
      button.textContent = p.code === "free" ? "Free forever" : isActive && state.subscription.planCode === p.code ? "Current plan" : isActive ? "Available after current plan" : "Choose " + p.name;
      button.disabled = p.code === "free" || isActive;
      if (!button.disabled) { button.dataset.planCode = p.code; button.addEventListener("click", () => buyPlan(p, button)); }
      card.append(button); root.append(card);
    });
  }
  function drawPagePicker() {
    const select = $("wb-page-select"); select.replaceChildren();
    (active()?.siteData.pages || []).forEach((p, index) => {
      const option = document.createElement("option"); option.value = String(index); option.textContent = p.title || "Page " + (index + 1); select.append(option);
    });
    select.value = String(state.pageIndex);
    select.disabled = !active();
  }
  function drawSections() {
    const root = $("wb-section-list"); root.replaceChildren();
    const current = page();
    if (!current?.sections?.length) { root.append(make("p", "wb-inspector-empty", "Add a section to start designing this page.")); return; }
    current.sections.forEach((s, i) => {
      const b = make("button", "wb-section-item" + (s.id === state.sectionId ? " active" : ""));
      b.type = "button"; b.draggable = true; b.dataset.sectionId = s.id;
      b.append(make("span", "wb-grip", "⠿"), make("strong", "", (i + 1) + ". " + (s.heading || s.type)), make("small", "", s.type));
      root.append(b);
    });
  }
  function field(label, key, value, multiline = false, options = null) {
    const wrap = make("label", "wb-field"); wrap.append(make("span", "", label));
    let control;
    if (options) {
      control = document.createElement("select");
      options.forEach(v => { const op = document.createElement("option"); op.value = v; op.textContent = v[0].toUpperCase() + v.slice(1); control.append(op); });
      control.value = value || options[0];
    } else if (multiline) { control = document.createElement("textarea"); control.rows = 3; control.value = value || ""; }
    else { control = document.createElement("input"); control.type = "text"; control.value = value || ""; }
    control.dataset.field = key; wrap.append(control); return wrap;
  }
  function deleteSection() {
    const pg = page();
    const selected = section();
    if (!pg || !selected) return;
    if (pg.sections.length <= 1) {
      notice("Keep at least one section on each page. Add another section before deleting this one.", "info");
      return;
    }
    if (!confirm("Delete this section from your website draft? You can add a new section later.")) return;
    const index = pg.sections.findIndex(item => item.id === selected.id);
    if (index < 0) return;
    pg.sections.splice(index, 1);
    state.sectionId = pg.sections[Math.min(index, pg.sections.length - 1)]?.id || null;
    drawEditor();
    notice("Section deleted from the draft. Save your changes when you're ready.", "success");
  }

  function drawInspector() {
    const root = $("wb-inspector-fields"); root.replaceChildren();
    const s = section();
    if (!s) { root.append(make("p", "wb-inspector-empty", "Select a section to edit its design and content.")); return; }
    root.append(
      field("Section type", "type", s.type, false, ["hero","features","services","about","process","stats","testimonial","contact","cta","faq","gallery","team","pricing","logos","portfolio","products","newsletter","banner","locations","menu","timeline"]),
      field("Layout", "layout", s.layout || "split", false, ["split","center","wide","cards","masonry","steps","list","quote","overlay"]),
      field("Section background", "background", s.background || "plain", false, ["plain","soft","dark","primary","accent"]),
      field("Eyebrow", "eyebrow", s.eyebrow),
      field("Heading", "heading", s.heading),
      field("Description", "body", s.body, true),
      field("Main image URL (Unsplash)", "imageUrl", s.imageUrl),
      field("Primary button", "buttonLabel", s.buttonLabel),
      field("Primary button link", "buttonUrl", s.buttonUrl),
      field("Secondary button", "secondaryButtonLabel", s.secondaryButtonLabel),
      field("Secondary button link", "secondaryButtonUrl", s.secondaryButtonUrl),
      field("Quote (optional)", "quote", s.quote, true),
      field("Quote author (optional)", "author", s.author),
      field("Cards (Title | Description | Image URL | Label | Meta)", "itemsText",
        (s.items || []).map(x => [x.title || "", x.body || "", x.imageUrl || "", x.label || "", x.meta || ""].join(" | ")).join("\n"), true)
    );
    const del = make("button", "wb-delete-section", "Delete this section");
    del.type = "button"; del.addEventListener("click", deleteSection); root.append(del);
  }
  function drawPreview() {
    const root = $("wb-preview");
    const project = active(), current = page();
    if (!project || !current) {
      root.replaceChildren(make("div", "wb-preview-empty", "Your complete website preview will appear here."));
      return;
    }
    if (!window.VerifyFlowSiteRenderer) {
      root.replaceChildren(make("div", "wb-preview-empty", "The visual design engine could not be loaded. Refresh the Preview."));
      return;
    }
    root.classList.add("vf-published-site");
    root.classList.toggle("is-mobile", state.device === "mobile");
    window.VerifyFlowSiteRenderer.render(root, {
      name: project.name,
      siteData: project.siteData,
      branding: { showPoweredBy: state.plan?.removeBranding !== true }
    }, {
      preview: true,
      pageIndex: state.pageIndex,
      onPageChange: index => {
        state.pageIndex = index;
        state.sectionId = page()?.sections[0]?.id || null;
        drawEditor();
      }
    });
  }
  function drawEditor() {
    const project = active();
    if (project && !project.siteData.pages[state.pageIndex]) state.pageIndex = 0;
    if (project && !state.sectionId) state.sectionId = project.siteData.pages[state.pageIndex]?.sections[0]?.id || null;
    drawProjects(); drawPagePicker(); drawSections(); drawInspector(); drawPreview(); drawButtons();
  }
  function drawButtons() {
    const p = active(), pg = page(), credits = Number(state.credits?.totalRemaining || 0);
    $("wb-save").disabled = !p || state.busy;
    $("wb-publish").disabled = !p || state.busy;
    $("wb-generate").disabled = !p || state.busy || !state.aiReady || credits < 20;
    $("wb-rewrite-section").disabled = !p || !section() || state.busy || !state.aiReady || credits < 3;
    $("wb-ai-status").textContent = !state.aiReady ? "The AI key and model could not be verified. Check the AI provider settings."
      : credits < 3 ? "Your AI credits are used up for now. You can keep editing, saving and publishing manually, or choose a plan."
      : credits < 20 ? "You have enough for a 3-credit section improvement, but need 20 credits for another complete AI website build."
      : "Full AI website generation uses 20 credits. Improving one selected section uses 3 credits. Failed requests return reserved credits.";
    $("wb-add-page").disabled = !p || pg && pg && p.siteData.pages.length >= (state.plan?.maxPages || 4);
    $("wb-remove-page").disabled = !p || p.siteData.pages.length <= 1;
    $("wb-add-section").disabled = !p;
    $("wb-primary-color").disabled = !p; $("wb-accent-color").disabled = !p;
    if ($("wb-font-family")) $("wb-font-family").disabled = !p;
    $("wb-editor-title").textContent = p ? p.name : "No website selected";
    $("wb-save-state").textContent = p ? (p.publishedAt ? "Published website · unsaved changes are private" : "Saved draft") : "Create a project to begin";
    if (p) {
      $("wb-primary-color").value = p.siteData.brand.primary;
      $("wb-accent-color").value = p.siteData.brand.accent;
      const brief = $("wb-site-prompt");
      if (brief && document.activeElement !== brief) brief.value = p.businessDescription || "";
      if ($("wb-font-family")) $("wb-font-family").value = p.siteData.brand.fontFamily || "Inter";
    }
    $("wb-device-desktop")?.classList.toggle("active", state.device === "desktop");
    $("wb-device-mobile")?.classList.toggle("active", state.device === "mobile");
  }
  function drawAll() {
    drawCredits(); drawPlans(); drawProjects(); drawEditor();
  }
  async function load() {
    try {
      const data = await api("/api/website-builder");
      state.projects = data.projects || []; state.plans = data.plans || []; state.plan = data.plan;
      state.subscription = data.subscription; state.credits = data.credits; state.aiReady = data.aiReady === true;
      if (!state.activeId && state.projects.length) state.activeId = state.projects[0].id;
      const failed = (data.usage || []).some(x => x.status === "failed");
      if (failed && !sessionStorage.getItem("vf-builder-failed-notice")) {
        sessionStorage.setItem("vf-builder-failed-notice", "1");
        notice("A previous AI attempt did not finish. Its reserved credits were returned.", "info");
      }
      drawAll();
    } catch (e) {
      notice(e.status === 401 ? "Please sign in to use Website Builder. Your projects are saved to your VerifyFlow account." : e.message, "error");
    }
  }
  $("wb-new-project").addEventListener("click", openCreate);
  $("wb-project-add").addEventListener("click", openCreate);
  function openCreate() {
    const current = active() || state.projects[0] || null;
    const limit = Number(state.plan?.maxWebsites || 1);
    const reuseExisting = Boolean(current && state.projects.length >= limit);
    const form = $("wb-create-form");
    form.dataset.projectId = reuseExisting ? current.id : "";
    form.elements.businessName.value = reuseExisting ? (current.businessName || current.name || "") : "";
    form.elements.businessType.value = reuseExisting ? (current.businessType || "") : "";
    form.elements.description.value = reuseExisting ? (current.businessDescription || "") : "";
    form.elements.style.value = reuseExisting ? (current.designStyle || "modern") : "modern";
    $("wb-create-submit").textContent = reuseExisting ? "Regenerate this website · 20 credits" : "Generate my website · 20 credits";
    $("wb-create-panel").hidden = false;
    $("wb-create-panel").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  async function runGeneration(project, businessName, businessType, description, style, button, updateBriefFirst = true) {
    if (!project || !description || description.trim().length < 3) {
      notice("Enter a few words describing the website you want.", "error");
      return false;
    }
    if (Number(state.credits?.totalRemaining || 0) < 20) {
      notice("A complete AI website uses 20 credits. Your current draft is safe; no credits were used.", "info");
      return false;
    }
    setBusy(button, true, "AI is designing your website…");
    state.busy = true; drawButtons();
    try {
      if (updateBriefFirst) {
        const updated = await api("/api/website-builder", {
          action: "update_brief", projectId: project.id, businessName,
          businessType, description, style
        });
        project.name = updated.project.name;
        project.businessName = updated.project.businessName;
        project.businessType = updated.project.businessType;
        project.businessDescription = updated.project.businessDescription;
        project.designStyle = updated.project.designStyle;
      }
      notice("AI is creating your pages, original copy, brand style and image layouts. Your existing draft is kept until the new build succeeds.", "info");
      const data = await api("/api/website-builder", {
        action: "generate", mode: "website", projectId: project.id,
        idempotencyKey: window.crypto?.randomUUID?.() || "wb_" + Date.now() + "_" + Math.random().toString(36).slice(2)
      });
      project.siteData = data.siteData;
      project.name = data.siteData.siteName || project.name;
      if (data.credits) state.credits = { ...state.credits, ...data.credits };
      state.pageIndex = 0; state.sectionId = project.siteData.pages[0]?.sections[0]?.id || null;
      drawCredits(); drawEditor();
      notice("Your complete AI website is ready. Review the pages, then save or publish when satisfied.", "success");
      return true;
    } catch (error) {
      notice(error.message || "Website generation failed. Your saved draft is safe and reserved credits are returned.", "error");
      return false;
    } finally {
      state.busy = false; setBusy(button, false); drawButtons();
    }
  }
  $("wb-new-project").addEventListener("click", openCreate);
  $("wb-project-add").addEventListener("click", openCreate);
  $("wb-close-create").addEventListener("click", () => { $("wb-create-panel").hidden = true; });
  $("wb-create-form").addEventListener("submit", async event => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const businessName = String(form.get("businessName") || "").trim();
    const businessType = String(form.get("businessType") || "").trim() || "General business";
    const description = String(form.get("description") || "").trim();
    const style = String(form.get("style") || "modern");
    if (businessName.length < 2 || description.length < 3) {
      notice("Enter your business name and a short description of what you want the website to do.", "error");
      return;
    }
    if (Number(state.credits?.totalRemaining || 0) < 20) {
      notice("You need 20 AI credits for a full website build. No credits were used.", "info");
      return;
    }
    if (!confirm("Generate your complete website from this short brief? This uses 20 AI credits only after the AI provider is ready. Failed builds return reserved credits.")) return;
    const button = $("wb-create-submit");
    setBusy(button, true, "Preparing your website…");
    try {
      const existingId = formElement.dataset.projectId || "";
      let project;
      if (existingId) {
        project = state.projects.find(item => item.id === existingId);
        if (!project) throw new Error("Your existing website project could not be found. Refresh and try again.");
      } else {
        const created = await api("/api/website-builder", {
          action: "create", businessName, businessType, description, style
        });
        project = created.project;
        state.projects.unshift(project);
        state.activeId = project.id;
      }
      state.activeId = project.id;
      state.pageIndex = 0;
      state.sectionId = project.siteData.pages[0]?.sections[0]?.id || null;
      $("wb-create-panel").hidden = true;
      await runGeneration(project, businessName, businessType, description, style, button, true);
      delete formElement.dataset.projectId;
      formElement.reset();
    } catch (error) {
      notice(error.message, "error");
    } finally {
      setBusy(button, false);
      drawEditor();
    }
  });
  $("wb-project-list").addEventListener("click", e => {
    const target = e.target.closest("[data-project-id]"); if (!target) return;
    state.activeId = target.dataset.projectId; state.pageIndex = 0; state.sectionId = active()?.siteData.pages[0]?.sections[0]?.id || null; drawEditor();
  });
  $("wb-page-select").addEventListener("change", e => { state.pageIndex = Number(e.target.value) || 0; state.sectionId = page()?.sections[0]?.id || null; drawEditor(); });
  $("wb-add-page").addEventListener("click", () => {
    const p = active(); if (!p || p.siteData.pages.length >= (state.plan?.maxPages || 4)) return;
    const n = p.siteData.pages.length + 1, slug = "page-" + n;
    p.siteData.pages.push({ slug, title: "Page " + n, sections: [{ id: "section-" + Date.now(), type: "hero", eyebrow: "", heading: "Your new page", body: "Start writing your page content here.", buttonLabel: "", buttonUrl: "", items: [] }] });
    state.pageIndex = p.siteData.pages.length - 1; state.sectionId = page().sections[0].id; drawEditor();
  });
  $("wb-remove-page").addEventListener("click", () => {
    const p = active(); if (!p || p.siteData.pages.length <= 1 || !confirm("Remove this page from your website draft?")) return;
    p.siteData.pages.splice(state.pageIndex, 1); state.pageIndex = Math.max(0, state.pageIndex - 1); state.sectionId = page()?.sections[0]?.id || null; drawEditor();
  });
  $("wb-add-section").addEventListener("click", () => {
    const pg = page(); if (!pg) return;
    const id = "section-" + Date.now();
    pg.sections.push({ id, type: "features", eyebrow: "", heading: "New section", body: "Describe this part of your business.", buttonLabel: "", buttonUrl: "", items: [{ title: "First feature", body: "Add a short explanation." }] });
    state.sectionId = id; drawEditor();
  });
  $("wb-section-list").addEventListener("click", e => {
    const target = e.target.closest("[data-section-id]"); if (!target) return;
    state.sectionId = target.dataset.sectionId; drawSections(); drawInspector(); drawPreview();
  });
  let dragging = null;
  $("wb-section-list").addEventListener("dragstart", e => {
    const target = e.target.closest("[data-section-id]"); if (!target) return;
    dragging = target.dataset.sectionId; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", dragging);
  });
  $("wb-section-list").addEventListener("dragover", e => { if (dragging) e.preventDefault(); });
  $("wb-section-list").addEventListener("drop", e => {
    e.preventDefault(); const target = e.target.closest("[data-section-id]"), pg = page();
    const from = pg?.sections.findIndex(s => s.id === dragging), to = pg?.sections.findIndex(s => s.id === target?.dataset.sectionId);
    if (from >= 0 && to >= 0 && from !== to) { const [item] = pg.sections.splice(from, 1); pg.sections.splice(to, 0, item); }
    dragging = null; drawEditor();
  });
  $("wb-inspector-fields").addEventListener("input", e => {
    const s = section(), key = e.target.dataset.field; if (!s || !key) return;
    if (key === "itemsText") s.items = e.target.value.split("\n").slice(0, 8).map(line => {
      const parts = line.split("|").map(part => part.trim());
      const imageUrl = /^https:\/\/images\.unsplash\.com\//i.test(parts[2] || "") ? parts[2].slice(0, 1000) : "";
      return { title: (parts[0] || "").slice(0, 100), body: (parts[1] || "").slice(0, 420), imageUrl, label: (parts[3] || "").slice(0, 60), meta: (parts[4] || "").slice(0, 100) };
    }).filter(x => x.title || x.body || x.imageUrl);
    else if (key === "buttonUrl" || key === "secondaryButtonUrl") s[key] = /^(https:\/\/|mailto:|tel:|#|\/)/i.test(e.target.value) && !e.target.value.startsWith("//") ? e.target.value.slice(0, 500) : "";
    else if (key === "imageUrl") s.imageUrl = /^https:\/\/images\.unsplash\.com\//i.test(e.target.value) ? e.target.value.slice(0, 1000) : "";
    else if (key === "layout") s.layout = ["split","center","wide","cards","masonry","steps","list","quote","overlay"].includes(e.target.value) ? e.target.value : "";
    else if (key === "background") s.background = ["plain","soft","dark","primary","accent"].includes(e.target.value) ? e.target.value : "";
    else s[key] = e.target.value.slice(0, key === "body" || key === "quote" ? 1100 : 500);
    drawPreview();
  });
  $("wb-device-desktop")?.addEventListener("click", () => { state.device = "desktop"; drawPreview(); drawButtons(); });
  $("wb-device-mobile")?.addEventListener("click", () => { state.device = "mobile"; drawPreview(); drawButtons(); });
  $("wb-font-family")?.addEventListener("change", e => { const p = active(); if (p) { p.siteData.brand.fontFamily = e.target.value; drawPreview(); } });
  $("wb-primary-color").addEventListener("input", e => { const p = active(); if (p) { p.siteData.brand.primary = e.target.value; drawPreview(); } });
  $("wb-accent-color").addEventListener("input", e => { const p = active(); if (p) { p.siteData.brand.accent = e.target.value; drawPreview(); } });
  async function saveDraft(showMessage = true) {
    const p = active(); if (!p) return false;
    const data = await api("/api/website-builder", { action: "save", projectId: p.id, siteData: p.siteData });
    p.siteData = data.siteData; p.updatedAt = data.updatedAt; drawProjects();
    if (showMessage) notice("Draft saved to your VerifyFlow account.", "success");
    return true;
  }
  $("wb-save").addEventListener("click", async () => {
    try { state.busy = true; drawButtons(); await saveDraft(); }
    catch (e) { notice(e.message, "error"); }
    finally { state.busy = false; drawButtons(); }
  });
  $("wb-publish").addEventListener("click", async () => {
    const p = active(); if (!p || !confirm("Publish this website on a public VerifyFlow link? You can continue to edit and republish it later.")) return;
    try {
      state.busy = true; drawButtons(); await saveDraft(false);
      const data = await api("/api/website-builder", { action: "publish", projectId: p.id });
      p.publishSlug = data.publishSlug; p.publishedAt = new Date().toISOString(); drawProjects();
      const a = make("a", "", "Open published website ↗"); a.href = data.url; a.target = "_blank"; a.rel = "noopener noreferrer";
      notice(data.message, "success"); $("wb-message").append(" ", a);
    } catch (e) { notice(e.message, "error"); }
    finally { state.busy = false; drawButtons(); }
  });
  $("wb-generate").addEventListener("click", async () => {
    const project = active();
    if (!project) return;
    const prompt = $("wb-site-prompt")?.value || project.businessDescription || "";
    const button = $("wb-generate");
    if (!prompt.trim() || prompt.trim().length < 3) {
      notice("Describe the website in a few words before generating.", "error");
      return;
    }
    if (!confirm("Create a new complete website from this brief? This uses 20 AI credits. Your current saved draft stays in place until the new build succeeds.")) return;
    await runGeneration(project, project.businessName || project.name, project.businessType || "General business", prompt.trim(), project.designStyle || "modern", button, true);
  });
  async function buyPlan(plan, button) {
    if (!confirm("Purchase the " + plan.name + " plan for " + money(plan.priceMinor) + " from your VerifyFlow wallet? It lasts 30 days and does not auto-renew.")) return;
    setBusy(button, true, "Activating…");
    try { const result = await api("/api/website-builder", { action: "subscribe", planCode: plan.code }); notice(result.message + " Your new AI credits are ready.", "success"); await load(); }
    catch (e) {
      notice(e.message, "error");
      if (e.data?.code === "WALLET_INSUFFICIENT_FUNDS") { const a = make("a", "", "Top up your wallet"); a.href = "/account.html?panel=wallet#panel-wallet"; $("wb-message").append(" ", a); }
    } finally { setBusy(button, false); drawPlans(); }
  }
  $("wb-rewrite-section").addEventListener("click", async () => {
    const p = active(), selected = section();
    if (!p || !selected || !confirm("Use 3 AI credits to improve the selected section's wording? Your layout and manually edited draft will be preserved.")) return;
    const button = $("wb-rewrite-section");
    setBusy(button, true, "Improving section…"); state.busy = true; drawButtons();
    try {
      const data = await api("/api/website-builder", {
        action: "rewrite_section",
        projectId: p.id,
        sectionId: selected.id,
        idempotencyKey: window.crypto?.randomUUID?.() || "wr_" + Date.now() + "_" + Math.random().toString(36).slice(2)
      });
      Object.assign(selected, data.section);
      if (data.credits) state.credits = { ...state.credits, ...data.credits };
      drawCredits(); drawEditor();
      notice("Your section has been improved. Review it and make any final edits before saving.", "success");
    } catch (error) {
      if (error.status === 402) {
        notice(error.message + " Your saved draft is unchanged; explore plans below.", "info");
        $("wb-plans").scrollIntoView({ behavior: "smooth" });
      } else notice(error.message, "error");
    } finally {
      state.busy = false; setBusy(button, false); drawButtons();
    }
  });
  load();
})();
