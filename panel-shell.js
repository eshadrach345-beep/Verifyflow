"use strict";
(() => {
  if (document.getElementById("vf-panel-nav")) return;
  const links = [
    { key: "home", label: "Home", icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>', href: "/dashboard.html" },
    { key: "domains", label: "Domains", icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/></svg>', href: "/domains.html" },
    { key: "otp", label: "OTP", icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M7 12h.01M12 12h.01M17 12h.01"/></svg>', href: "/dashboard.html?category=sms#catalogue" },
    { key: "topup", label: "Top up", icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M2.5 10h19M7 15h4"/></svg>', href: "/account.html?panel=wallet#panel-wallet" }
  ];
  const path = location.pathname;
  const category = new URLSearchParams(location.search).get("category") || "";
  const active = (path === "/" || (path.endsWith("dashboard.html") && !category)) ? "home" :
    path.endsWith("account.html") && location.hash.includes("wallet") ? "topup" :
    path.endsWith("domains.html") ? "domains" : category === "sms" ? "otp" : "";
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
    '<span class="vf-nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg></span><span>More</span></button>';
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
    '<a href="/dashboard.html?category=rentals#catalogue"><span>◉</span>Number rentals</a>' +
    '<a href="/dashboard.html?category=dedicated#catalogue"><span>▣</span>Dedicated numbers</a>' +
    '<a href="/dashboard.html?category=hlr#catalogue"><span>⌕</span>HLR lookup</a>' +
    '<a href="/dashboard.html?category=proxies#catalogue"><span>◎</span>Mobile proxies</a>' +
    '<a href="/dashboard.html?category=marketing#catalogue"><span>✦</span>Social Media</a>' +
    '<a href="/domains.html"><span>⌘</span>Domain names</a>' +
    '<a href="/website-builder"><span>✦</span>Website Builder</a>' +
    '<a href="/business-email.html"><span>✉</span>Business Email</a>' +
    '<a href="/hosting.html#vf-web-hosting-section"><span>▤</span>Web hosting</a>' +
    '<a href="/hosting.html#vf-vps-section"><span>▣</span>VPS &amp; RDP</a>' +
    '<a href="/account.html"><span>◉</span>My account & orders</a>' +
    '<a href="/account.html?panel=wallet#panel-wallet"><span><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M2.5 10h19M7 15h4"/></svg></span>Wallet activity</a>' +
    '<a href="/referrals"><span>$</span>Refer & earn cash</a>' +
    '<a href="/faq.html"><span>?</span>Help & support</a>';
  document.body.append(backdrop, more, nav);

  const profileRequest = fetch("/api/auth/me", {
    credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" }
  }).then(response => response.ok ? response.json() : null).then(data => {
    const user = data?.user;
    const heading = document.querySelector(".dash-heading h1");
    const stripTitle = document.querySelector(".customer-strip-copy strong");
    const stripText = document.querySelector(".customer-strip-copy span");
    const stripLink = document.querySelector(".customer-strip > a");
    const account = document.querySelector(".vf-account");
    if (user) {
      const firstName = String(user.fullName || user.email || "there").trim().split(/[\s@]+/)[0];
      if (heading) heading.textContent = "Welcome, " + firstName + "!";
      if (stripTitle) stripTitle.textContent = user.fullName ? "Your account is ready" : "Finish setting up your account";
      if (stripText) stripText.textContent = user.fullName
        ? "Your wallet, orders and services are ready in one place."
        : "Add your name and country. It only takes a minute.";
      if (stripLink) {
        stripLink.href = user.fullName ? "/account.html" : "/account.html?panel=profile#panel-profile";
        stripLink.innerHTML = (user.fullName ? "View profile" : "Finish setup") + " <b>→</b>";
      }
      if (account) account.setAttribute("aria-label", "Account for " + String(user.fullName || user.email));
    } else {
      if (stripTitle) stripTitle.textContent = "Create your VerifyFlow account";
      if (stripText) stripText.textContent = "Sign in to manage your wallet, orders and service activity.";
      if (stripLink) { stripLink.href = "/account.html"; stripLink.innerHTML = "Sign in / Register <b>→</b>"; }
    }
  }).catch(() => {});

  const topbar = document.querySelector(".vf-topbar");
  const accountLink = topbar?.querySelector(".vf-account");
  if (topbar && accountLink) {
    const balanceLink = document.createElement("a");
    balanceLink.className = "vf-panel-balance";
    balanceLink.href = "/account.html?panel=wallet#panel-wallet";
    balanceLink.innerHTML = '<small>Wallet balance</small><strong id="vf-panel-balance-value">Sign in</strong>';
    const appsButton = document.createElement("button");
    appsButton.type = "button";
    appsButton.className = "vf-panel-header-action";
    appsButton.setAttribute("aria-label", "Open services menu");
    appsButton.innerHTML = "▦";
    const alertsLink = document.createElement("a");
    alertsLink.className = "vf-panel-header-action";
    alertsLink.href = "/account.html#panel-orders";
    alertsLink.setAttribute("aria-label", "View your orders");
    alertsLink.innerHTML = "♧";
    topbar.insertBefore(balanceLink, accountLink);
    topbar.insertBefore(appsButton, accountLink);
    topbar.insertBefore(alertsLink, accountLink);
    fetch("/api/wallet", { credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } })
      .then(response => response.ok ? response.json() : null)
      .then(data => {
        const value = document.getElementById("vf-panel-balance-value");
        if (value && data?.ok) value.textContent = new Intl.NumberFormat("en-US", {
          style: "currency", currency: "USD"
        }).format(Number(data.wallet?.balanceMinor || 0) / 100);
      }).catch(() => {});
  }
  const trigger = document.getElementById("vf-panel-more-trigger");
  const headerApps = document.querySelector(".vf-panel-header-action[aria-label='Open services menu']");
  const close = () => {
    more.hidden = true;
    backdrop.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
  };
  headerApps?.addEventListener("click", () => trigger.click());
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