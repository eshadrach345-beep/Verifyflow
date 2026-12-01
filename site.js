"use strict";
// Published Website Builder sites: /s/<site> and /s/<site>/<page>.
// The older /site.html?site=<site>&page=<page> links keep working.
(function () {
  var root = document.getElementById("vf-published-site");
  var params = new URLSearchParams(location.search);
  var hostName = location.hostname.toLowerCase();
  // A customer's own domain (connected in the Website Builder) serves their site at "/".
  var customHost = !/(^|\.)verifyflow\.us\.ci$|\.vercel\.app$|^localhost$|^127\./.test(hostName);
  var match = /^\/s\/([a-z0-9][a-z0-9-]{1,80})(?:\/([a-z0-9-]{1,60}))?\/?$/i.exec(location.pathname);
  if (customHost && !match) {
    var segment = (/^\/([a-z0-9-]{1,60})\/?$/i.exec(location.pathname) || [])[1] || "home";
    loadSite("/api/website-builder?host=" + encodeURIComponent(hostName.replace(/^www\./, "")), { pageSlug: segment.toLowerCase(), basePath: "" });
    return;
  }
  var slug = (match ? match[1] : params.get("site") || "").toLowerCase();
  var pageSlug = (match ? match[2] : params.get("page")) || "home";
  function fail(message) {
    root.replaceChildren();
    root.className = "vf-published-site vf-site-error";
    root.textContent = message;
  }
  if (!/^[a-z0-9][a-z0-9-]{1,80}$/.test(slug)) return fail("This website link is invalid.");
  // Old-style links move to the clean address without reloading.
  if (!match && history.replaceState) {
    history.replaceState(null, "", "/s/" + slug + (pageSlug && pageSlug !== "home" ? "/" + encodeURIComponent(pageSlug) : "") + location.hash);
  }
  loadSite("/api/website-builder?site=" + encodeURIComponent(slug), { siteSlug: slug, pageSlug: pageSlug, basePath: "/s/" + slug });

  function loadSite(endpoint, options) {
  fetch(endpoint, { cache: "no-store", headers: { Accept: "application/json" } })
    .then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (data) {
        if (!response.ok || !data.ok) throw new Error(data.error || "This website is not available.");
        return data;
      });
    })
    .then(function (data) {
      if (!window.VerifyFlowSiteRenderer) throw new Error("This website could not be displayed. Please refresh the page.");
      window.VerifyFlowSiteRenderer.render(root, data, options);
      if (location.hash) {
        var target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
        if (target) target.scrollIntoView();
      }
    })
    .catch(function (error) { fail(error.message || "This website is unavailable."); });
  }
})();
