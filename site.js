"use strict";
(() => {
  const root = document.getElementById("vf-published-site");
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = String(text); return n; };
  const safeUrl = value => /^(https:\/\/|mailto:|tel:|#|\/)/i.test(String(value || "")) && !String(value).startsWith("//") ? String(value) : "#";
  function image(src, alt, cls) {
    if (!src || !/^https:\/\/images\.unsplash\.com\//i.test(src)) return null;
    const wrap=el("div",cls||"vf-site-image"),img=el("img","","");
    img.src=src;img.alt=alt||"";img.loading="lazy";img.decoding="async";img.addEventListener("error",()=>wrap.remove());wrap.append(img);return wrap;
  }
  function renderItems(section) {
    if(!Array.isArray(section.items)||!section.items.length)return null;
    if(section.type==="faq"){
      const list=el("div","vf-site-faq");
      section.items.forEach(item=>{const details=el("details","");details.append(el("summary","",item.title),el("p","",item.body));list.append(details);});
      return list;
    }
    const cards=el("div","vf-site-items type-"+section.type);
    section.items.forEach(item=>{const card=el("article",""),visual=image(item.imageUrl,item.title,"vf-site-card-image");if(visual)card.append(visual);card.append(el("strong","",item.title),el("span","",item.body));cards.append(card);});
    return cards;
  }
  function render(data) {
    const site=data.siteData;
    document.title=(site.siteName||data.name||"Website")+" — VerifyFlow";
    root.style.setProperty("--site-primary",site.brand.primary);
    root.style.setProperty("--site-accent",site.brand.accent);
    root.style.setProperty("--site-bg",site.brand.background);
    root.style.setProperty("--site-text",site.brand.text);
    root.replaceChildren();
    const nav=el("header","vf-site-nav");nav.append(el("strong","",site.siteName||data.name));
    const navLinks=el("nav","");
    site.pages.forEach((page,index)=>{const link=el("a","",page.title||"Page "+(index+1));link.href="#vf-page-"+index;navLinks.append(link);});
    nav.append(navLinks);root.append(nav);
    site.pages.forEach((page,pageIndex)=>{
      const pageRoot=el("div","vf-site-page");pageRoot.id="vf-page-"+pageIndex;
      page.sections.forEach(section=>{
        const type=["hero","features","services","about","testimonial","contact","cta","faq","gallery"].includes(section.type)?section.type:"features";
        const block=el("section","vf-site-section type-"+type+(type==="hero"?" hero":""));
        const inner=el("div","vf-site-container");
        if(type==="hero"){
          const copy=el("div","vf-site-hero-copy");
          if(section.eyebrow)copy.append(el("div","vf-site-eyebrow",section.eyebrow));
          copy.append(el("h1","",section.heading||site.siteName));
          if(section.body)copy.append(el("p","",section.body));
          if(section.buttonLabel){const link=el("a","vf-site-button",section.buttonLabel);link.href=safeUrl(section.buttonUrl);link.rel="noopener noreferrer";copy.append(link);}
          inner.append(copy);
          const visual=image(section.imageUrl,section.heading||site.siteName,"vf-site-hero-image");if(visual)inner.append(visual);
        }else{
          if(section.eyebrow)inner.append(el("div","vf-site-eyebrow",section.eyebrow));
          inner.append(el("h2","",section.heading||""));
          if(section.body)inner.append(el("p","",section.body));
          const items=renderItems(section);if(items)inner.append(items);
          if(section.buttonLabel){const link=el("a","vf-site-button",section.buttonLabel);link.href=safeUrl(section.buttonUrl);link.rel="noopener noreferrer";inner.append(link);}
        }
        block.append(inner);pageRoot.append(block);
      });
      root.append(pageRoot);
    });
    if(data.branding?.showPoweredBy!==false)root.append(el("footer","vf-site-footer","Website built with VerifyFlow · "+(site.siteName||data.name)));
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
