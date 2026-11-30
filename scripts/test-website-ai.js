"use strict";
// Website Builder AI pipeline: retries, JSON repair, page fallbacks and the
// rule that one failed inner page never sinks the whole website.
const assert = require("node:assert/strict");
const ai = require("../lib/website-ai");
const { normalizeSite, assignImages, normalizeContact } = require("../lib/website-builder");

const config = { key: "test", endpoint: "https://ai.example/v1/chat/completions", model: "test-model" };
const project = {
  business_name: "Ada's Kitchen", business_type: "Restaurant", design_style: "elegant",
  business_description: "Nigerian restaurant in Lekki serving jollof, suya and small chops. Catering for events.",
  contact: normalizeContact({ phone: "+234 803 123 4567", whatsapp: "+2348031234567", email: "hello@adaskitchen.ng", hours: "Mon–Sat 10am–10pm" })
};
const plan = { maxPages: 5 };

function reply(content, finish = "stop", status = 200) {
  return {
    ok: status >= 200 && status < 300, status,
    async json() { return { choices: [{ message: { content: typeof content === "string" ? content : JSON.stringify(content) }, finish_reason: finish }] }; },
    async text() { return typeof content === "string" ? content : JSON.stringify(content); }
  };
}
function section(id, type, extra = {}) {
  return { id, type, eyebrow: "Eyebrow", heading: "Heading for " + id, body: "Specific helpful body copy for " + id + ".", items: [{ title: "Item one", body: "Body one", icon: "star" }, { title: "Item two", body: "Body two", icon: "bolt" }], ...extra };
}
const blueprint = {
  siteName: "Ada's Kitchen", tagline: "Lagos flavour, made with care", voice: "warm, proud, inviting",
  brand: { primary: "#7a1f12", accent: "#f2b134", background: "#fffaf3", text: "#22150f", fontFamily: "Playfair Display" },
  seo: { title: "Ada's Kitchen — Lekki", description: "Jollof, suya and small chops in Lekki." },
  pages: [
    { slug: "menu", title: "Menu", sections: [{ type: "menu" }] },
    { slug: "home", title: "Home", sections: [{ type: "hero" }] },
    { slug: "catering", title: "Catering", sections: [{ type: "services" }] },
    { slug: "contact", title: "Contact", sections: [{ type: "contact" }] }
  ]
};
function pageFor(prompt) {
  const slug = (prompt.match(/This page plan: (\{.*\})/) || [])[1];
  const planned = slug ? JSON.parse(slug) : {};
  const count = planned.slug === "home" ? 7 : 4;
  return { slug: planned.slug, title: planned.title, sections: Array.from({ length: count }, (_, i) => section(planned.slug + "-" + i, i === 0 && planned.slug === "home" ? "hero" : i === 1 ? "gallery" : "services")) };
}

(async () => {
  // parseModelJson repairs fences, trailing commas and wrapping text.
  assert.deepEqual(ai.parseModelJson("```json\n{\"a\":1,}\n```"), { a: 1 });
  assert.deepEqual(ai.parseModelJson("Sure! {\"a\":[1,2,],\"b\":\"x\"} Hope it helps"), { a: [1, 2], b: "x" });
  assert.throws(() => ai.parseModelJson("no json here"), /not valid JSON/);

  // chatJson: 429 then truncated then good -> succeeds on the third attempt.
  let calls = 0;
  const flaky = async () => { calls++; if (calls === 1) return reply("busy", "stop", 429); if (calls === 2) return reply("{\"a\":", "length"); return reply({ ok: true }); };
  const realSetTimeout = global.setTimeout;
  global.setTimeout = (fn, ms, ...rest) => realSetTimeout(fn, Math.min(ms, 5), ...rest);
  assert.deepEqual(await ai.chatJson(config, [{ role: "user", content: "x" }], { fetchImpl: flaky, attempts: 3 }), { ok: true });
  assert.equal(calls, 3);

  // A provider that rejects response_format is retried without it at once.
  let sawFormat = [];
  const noJsonMode = async (_url, init) => {
    const body = JSON.parse(init.body); sawFormat.push(Boolean(body.response_format));
    return body.response_format ? reply("response_format is not supported", "stop", 400) : reply({ fine: 1 });
  };
  assert.deepEqual(await ai.chatJson(config, [{ role: "user", content: "x" }], { fetchImpl: noJsonMode, attempts: 1 }), { fine: 1 });
  assert.deepEqual(sawFormat, [true, false]);

  // A 401 is not retried.
  let authCalls = 0;
  await assert.rejects(ai.chatJson(config, [{ role: "user", content: "x" }], { fetchImpl: async () => { authCalls++; return reply("no", "stop", 401); }, attempts: 3 }));
  assert.equal(authCalls, 1);

  // Full build: home moves first, the catering page fails twice, then the whole
  // build still succeeds with the other pages; progress is reported.
  const progress = [];
  let cateringAttempts = 0;
  const builder = async (_url, init) => {
    const body = JSON.parse(init.body);
    const prompt = body.messages[body.messages.length - 1].content + body.messages.map(m => m.content).join("\n");
    if (/Plan a complete premium website/.test(prompt)) return reply(blueprint);
    if (/"slug":"catering"/.test(prompt)) { cateringAttempts++; return reply({ slug: "catering", sections: [section("c", "services", { body: "Lorem ipsum dolor" })] }); }
    if (/"slug":"menu"/.test(prompt) && !/Write 4 to 5 sections/.test(prompt)) return reply({ slug: "menu", sections: [section("m", "menu")] }); // too short -> compact retry
    return reply(pageFor(prompt));
  };
  const site = await ai.generateWebsite({ config, project, plan, fetchImpl: builder, onProgress: p => progress.push(p) });
  assert.equal(site.pages[0].slug, "home");
  assert.equal(site.pages[0].sections.length, 7);
  assert.deepEqual(site.pages.map(p => p.slug), ["home", "menu", "contact"]);
  assert.equal(site.skippedPages, 1);
  assert.ok(cateringAttempts >= 2, "failed page was retried");
  assert.equal(progress[0].stage, "plan");
  assert.equal(progress[progress.length - 1].stage, "finish");

  // Prompts carry the owner's real contact facts and forbid invented ones.
  let firstPrompt = "";
  await ai.generateWebsite({ config, project, plan, fetchImpl: async (_u, init) => { const b = JSON.parse(init.body); firstPrompt = firstPrompt || b.messages.map(m => m.content).join("\n"); return builder(_u, init); } });
  assert.match(firstPrompt, /\+234 803 123 4567/);
  assert.match(firstPrompt, /hello@adaskitchen\.ng/);
  assert.match(firstPrompt, /Never fabricate facts/);

  // If the home page cannot be written, the build fails (credits get refunded by the handler).
  const brokenHome = async (u, init) => {
    const body = JSON.parse(init.body);
    const prompt = body.messages.map(m => m.content).join("\n");
    if (/"slug":"home"/.test(prompt)) return reply("garbage");
    return builder(u, init);
  };
  await assert.rejects(ai.generateWebsite({ config, project, plan, fetchImpl: brokenHome }), error => error.code === "AI_PAGE_FAILED");

  // Placeholder detection.
  assert.deepEqual(ai.pageProblems({ sections: [section("a", "hero", { heading: "[Your heading]" })] }, 1), ["placeholder text"]);
  assert.deepEqual(ai.pageProblems({ sections: [section("a", "hero")] }, 1), []);

  // Page count follows the brief, capped by plan.
  assert.equal(ai.targetPageCount({ maxPages: 4 }, "anything"), 4);
  assert.equal(ai.targetPageCount({ maxPages: 25 }, "I need a 7 page website"), 7);
  assert.equal(ai.targetPageCount({ maxPages: 5 }, "I need a 7 page website"), 5);

  // Images: spread across pages and never more than twice on one page.
  const illustrated = normalizeSite(assignImages({ ...site, contact: project.contact }, "restaurant"), { maxPages: 5 });
  for (const page of illustrated.pages) {
    const counts = {};
    for (const s of page.sections) {
      for (const url of [s.imageUrl, ...s.items.map(i => i.imageUrl)].filter(Boolean)) counts[url] = (counts[url] || 0) + 1;
    }
    assert.ok(Object.values(counts).every(n => n <= 2), "an image repeats more than twice on " + page.slug);
  }
  assert.equal(illustrated.pages[0].sections[0].imageUrl.startsWith("https://images.unsplash.com/"), true);
  assert.equal(illustrated.contact.phone, "+234 803 123 4567");
  assert.equal(illustrated.pages[0].sections[0].items[0].icon, "star");

  // Contact normalisation rejects unsafe values.
  const contact = normalizeContact({ phone: "call me", email: "bad", instagram: "javascript:alert(1)", facebook: "https://facebook.com/ada", x: "@ada" });
  assert.equal(contact.phone, "");
  assert.equal(contact.email, "");
  assert.equal(contact.instagram, "");
  assert.equal(contact.facebook, "https://facebook.com/ada");
  assert.equal(contact.x, "https://x.com/ada");

  global.setTimeout = realSetTimeout;
  console.log("Website Builder AI pipeline tests passed.");
})().catch(error => { console.error(error); process.exit(1); });

// Every element the builder script looks up must exist on the page.
{
  const fs = require("node:fs");
  const js = fs.readFileSync(require("node:path").join(__dirname, "../website-builder.js"), "utf8");
  const html = fs.readFileSync(require("node:path").join(__dirname, "../website-builder.html"), "utf8");
  const ids = [...new Set([...js.matchAll(/\$\("([a-z0-9-]+)"\)/g)].map(m => m[1]))];
  const missing = ids.filter(id => !html.includes('id="' + id + '"'));
  assert.deepEqual(missing, [], "builder page is missing elements: " + missing.join(", "));
  assert.match(html, /id="wb-build-pct"/, "build screen shows a percentage");
}
