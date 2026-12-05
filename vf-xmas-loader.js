// VerifyFlow Christmas season loader.
// The Christmas theme (vf-christmas.css + vf-christmas.js) is switched on for December only,
// by Lagos time (UTC+1). Outside December this file does nothing and nothing else is downloaded.
// Preview or hide it on any day with ?xmas=on or ?xmas=off (remembered for the browser tab).
(function (root) {
  "use strict";
  var LAGOS_OFFSET = 60 * 60 * 1000; // UTC+1, no daylight saving
  function christmasActive(now) {
    var d = new Date((now instanceof Date ? now.getTime() : Number(now)) + LAGOS_OFFSET);
    return d.getUTCMonth() === 11;
  }
  root.vfChristmasActive = christmasActive;
  if (typeof document === "undefined" || !document.head) return;

  var mode = null;
  try {
    var m = /[?&]xmas=(on|off)\b/.exec(location.search);
    if (m) sessionStorage.setItem("vf_xmas_preview", m[1]);
    mode = (m && m[1]) || sessionStorage.getItem("vf_xmas_preview");
  } catch (e) {}
  var on = mode === "on" ? true : mode === "off" ? false : christmasActive(new Date());
  if (!on) return;

  root.__vfXmas = true;
  document.documentElement.classList.add("vf-xmas");
  var css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = "/vf-christmas.css?v=1";
  document.head.appendChild(css);
  var js = document.createElement("script");
  js.src = "/vf-christmas.js?v=1";
  js.defer = true;
  document.head.appendChild(js);
})(typeof window !== "undefined" ? window : globalThis);
