"use strict";
(function () {
  const root = document.getElementById("vf-published-site");
  const params = new URLSearchParams(location.search);
  const slug = params.get("site") || "";
  const pageSlug = params.get("page") || "home";
  if (!/^[a-z0-9][a-z0-9-]{1,80}$/.test(slug)) {
    root.textContent = "This website link is invalid.";
    root.classList.add("vf-site-error");
    return;
  }
  fetch("/api/website-builder?site=" + encodeURIComponent(slug), {
    cache: "no-store",
    headers: { Accept: "application/json" }
  })
    .then(async function (response) {
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || "Website not found.");
      return data;
    })
    .then(function (data) {
      if (!window.VerifyFlowSiteRenderer) throw new Error("The website display engine is unavailable.");
      window.VerifyFlowSiteRenderer.render(root, data, { siteSlug: slug, pageSlug: pageSlug });
    })
    .catch(function (error) {
      root.textContent = error.message || "This website is unavailable.";
      root.classList.add("vf-site-error");
    });
})();
