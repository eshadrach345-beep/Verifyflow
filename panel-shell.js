"use strict";
(() => {
  if (document.getElementById("vf-panel-nav")) return;
  const links = [
    { key: "home", label: "Home", icon: "⌂", href: "/" },
    { key: "esim", label: "eSIM", icon: "▤", href: "/dashboard.html?category=esim#catalogue" },
    { key: "otp", label: "OTP", icon: "▣", href: "/dashboard.html?category=sms#catalogue" },
    { key: "topup", label: "Top up", icon: "▱", href: "/account.html#panel-wallet" }
  ];
  const path = location.pathname;
  const category = new URLSearchParams(location.search).get("category") || "";
  const active = path === "/" ? "home" :
    path.endsWith("account.html") && location.hash.includes("wallet") ? "topup" :
    category === "esim" ? "esim" : category === "sms" ? "otp" : "";
  const nav = document.createElement("nav");
  nav.id = "vf-panel-nav";
  nav.className = "vf-panel-nav";
  nav.setAttribute("aria-label", "Main navigation");
  nav.innerHTML = links.map(item =>
    '<a href="' + item.href + '" class="' + (active === item.key ? "is-active" : "") + '"' +
    (active === item.key ? ' aria-current="page"' : "") + '><span class="vf-nav-icon" aria-hidden="true">' +
    item.icon + '</span><span>' + item.label + '</span></a>'
  ).join("") +
    '<button type="button" id="vf-panel-more-trigger" aria-expanded="false" aria-controls="vf-panel-more">' +
    '<span class="vf-nav-icon" aria-hidden="true">☰</span><span>More</span></button>';
  const backdrop = document.createElement("div");
  backdrop.id = "vf-panel-more-backdrop";
  backdrop.className = "vf-panel-more-backdrop";
  backdrop.hidden = true;
  const more = document.createElement("div");
  more.id = "vf-panel-more";
  more.className = "vf-panel-more";
  more.hidden = true;
  more.setAttribute("role", "dialog");
  more.setAttribute("aria-label", "More VerifyFlow services");
  more.innerHTML = '<strong>More services & account</strong>' +
    '<a href="/dashboard.html#catalogue"><span>▦</span>All products</a>' +
    '<a href="/dashboard.html?category=hlr#catalogue"><span>⌕</span>HLR lookup</a>' +
    '<a href="/dashboard.html?category=proxies#catalogue"><span>◎</span>Mobile proxies</a>' +
    '<a href="/dashboard.html?category=marketing#catalogue"><span>✦</span>Social Media</a>' +
    '<a href="/dashboard.html?category=rdp#catalogue"><span>▣</span>RDP servers</a>' +
    '<a href="/account.html"><span>◉</span>My account & orders</a>' +
    '<a href="/account.html#panel-wallet"><span>▱</span>Wallet activity</a>' +
    '<a href="/faq.html"><span>?</span>Help & support</a>';
  document.body.append(backdrop, more, nav);
  const trigger = document.getElementById("vf-panel-more-trigger");
  const close = () => {
    more.hidden = true;
    backdrop.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
  };
  trigger.addEventListener("click", () => {
    const opening = more.hidden;
    more.hidden = !opening;
    backdrop.hidden = !opening;
    trigger.setAttribute("aria-expanded", String(opening));
  });
  backdrop.addEventListener("click", close);
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") close();
  });
  more.addEventListener("click", event => {
    if (event.target.closest("a")) close();
  });
})();