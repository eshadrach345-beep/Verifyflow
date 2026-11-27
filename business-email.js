(() => {
  const domainSelect = document.getElementById("vf-mail-domain");
  const domainTypeSelect = document.getElementById("vf-mail-domain-type");
  const registeredDomainPanel = document.getElementById("vf-mail-registered-domain");
  const externalDomainPanel = document.getElementById("vf-mail-external-domain");
  const externalDomainInput = document.getElementById("vf-mail-external-domain-name");
  const authorizeDnsInput = document.getElementById("vf-mail-authorize-dns");
  const issueVerificationButton = document.getElementById("vf-mail-issue-verification");
  const verifyDomainButton = document.getElementById("vf-mail-verify-domain");
  const verificationEl = document.getElementById("vf-mail-domain-verification");
  const quantitySelect = document.getElementById("vf-mail-quantity");
  const mailboxesEl = document.getElementById("vf-mail-mailboxes");
  const priceEl = document.getElementById("vf-mail-price");
  const priceNote = document.getElementById("vf-mail-price-note");
  const checkoutButton = document.getElementById("vf-mail-checkout");
  const statusEl = document.getElementById("vf-mail-status");
  const ordersEl = document.getElementById("vf-mail-orders");
  let overview = null;
  let priceKey = "";
  let externalDomainChallenge = null;
  let externalVerifiedToken = "";
  let registeredDomains = [];

  function selectedDomain() {
    if (domainTypeSelect.value === "external") {
      const entered = String(externalDomainInput.value || "").trim().toLowerCase();
      return externalVerifiedToken && externalDomainChallenge?.domain === entered ? entered : "";
    }
    return domainSelect.value;
  }

  function applyDomainMode() {
    const external = domainTypeSelect.value === "external";
    registeredDomainPanel.hidden = external;
    externalDomainPanel.hidden = !external;
    updatePrice();
  }

  const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  }[ch]));
  const money = minor => "$" + (Number(minor) / 100).toFixed(2);
  let activeCheckoutKey = crypto.randomUUID();

  function renderMailboxes() {
    const count = Math.max(1, Math.min(10, Number(quantitySelect.value) || 1));
    const previous = [...mailboxesEl.querySelectorAll(".vf-mail-mailbox")].map(row => ({
      prefix: row.querySelector("[data-prefix]")?.value || "",
      displayName: row.querySelector("[data-name]")?.value || ""
    }));
    mailboxesEl.innerHTML = Array.from({ length: count }, (_, index) => {
      const row = previous[index] || {};
      return '<article class="vf-mail-mailbox"><h3>Mailbox ' + (index + 1) + '</h3>' +
        '<div><label>Address prefix</label><input data-prefix maxlength="64" autocomplete="off" placeholder="info" value="' + esc(row.prefix || (["info","sales","support","admin","hello","billing","team","orders","contact","service"][index])) + '" required></div>' +
        '<div><label>Display name</label><input data-name maxlength="80" autocomplete="name" placeholder="Your name or team name" value="' + esc(row.displayName || "") + '" required></div>' +
        '<div class="wide"><label>Initial mailbox password</label><input data-password type="password" minlength="12" maxlength="128" autocomplete="new-password" placeholder="12+ characters with uppercase, lowercase, number and symbol" required></div>' +
        '</article>';
    }).join("");
    updatePrice();
  }

  function updatePrice() {
    const count = Number(quantitySelect.value) || 1;
    const unit = Number(overview?.pricePerMailboxMinor || 0);
    const configured = overview?.priceConfigured === true && overview?.checkoutConfigured === true &&
      Number.isSafeInteger(unit) && unit > 0;
    const discountPercent = count >= 10 ? 15 : count >= 5 ? 10 : count >= 2 ? 5 : 0;
    const discountedUnit = Math.round(unit * (100 - discountPercent) / 100);
    const total = discountedUnit * count;
    priceKey = configured ? String(total) : "";
    if (!configured) {
      priceEl.textContent = "Not yet available";
      priceNote.textContent = overview?.checkoutBlockedReason || (overview?.priceConfigured
        ? "Mailbox pricing or the secure webmail/DNS configuration is not ready yet. No payment will be collected."
        : "VerifyFlow is completing its Business Email price setup. No payment will be collected until a price is configured.");
      checkoutButton.disabled = true;
      return;
    }
    priceEl.textContent = money(total);
    priceNote.textContent = money(discountedUnit) + " per mailbox" +
      (discountPercent ? " · " + discountPercent + "% quantity discount (saved " + money((unit - discountedUnit) * count) + ")" : "") +
      " · before applicable VAT · Automatic Openprovider setup first, with manual fulfilment fallback";
    checkoutButton.disabled = !selectedDomain();
  }

  function renderOrders(orders) {
    if (!orders.length) {
      ordersEl.textContent = "No Business Email subscriptions yet.";
      return;
    }
    ordersEl.innerHTML = orders.map(order => {
      const state = order.dnsStatus === "active" ? "Active" :
        order.status === "manual_pending" ? "Payment received — setup queued with VerifyFlow" :
        order.dnsStatus === "manual_review" ? "Mailboxes created — DNS setup required" :
        order.dnsStatus === "propagating" ? "Connecting DNS — checking for records" :
        String(order.status || "Pending").replace(/_/g, " ");
      const webmail = overview?.webmailUrl ? '<a href="' + esc(overview.webmailUrl) + '" target="_blank" rel="noopener noreferrer">Open webmail ↗</a>' : "";
      const addresses = (order.mailboxes || []).map(item =>
        '<div class="vf-mailbox-item"><strong>' + esc(item.emailAddress) + '</strong><small>' +
        (item.quotaMb ? esc(item.quotaMb) + ' MB · ' : '') + esc(item.status || 'Pending') + '</small>' +
        (item.status === "active"
          ? '<button type="button" data-reveal-mailbox="' + esc(item.id) + '">Show password</button>' +
            '<code data-password-for="' + esc(item.id) + '" hidden></code>'
          : '') + '</div>'
      ).join("");
      const dnsRows = order.dnsStatus !== "manual_review" ? "" :
        (order.dnsRecords || []).map(record =>
          '<div class="vf-mail-order"><strong>' + esc(record.host || "@") + ' · ' + esc(record.type) +
          (record.priority ? ' · Priority ' + esc(record.priority) : '') + '</strong><code>' +
          esc(record.value) + '</code>' + (record.note ? '<small>' + esc(record.note) + '</small>' : '') + '</div>'
        ).join("");
      const dnsNotice = order.dnsStatus === "manual_review"
        ? '<p class="vf-mail-muted">Add these email DNS records at your domain provider. Existing mail routing and SPF records should be reviewed before changing them. VerifyFlow will keep checking for the required records when you open this page.</p>'
        : order.dnsStatus === "propagating"
          ? '<p class="vf-mail-muted">DNS records were submitted with your permission. VerifyFlow is checking propagation.</p>' : "";
      return '<article class="vf-mail-order"><strong>' + esc(order.domain) + '</strong><small>Order ' +
        esc(order.orderNumber || "") + ' · ' + esc(state) + ' · ' +
        (order.domainSource === "external" ? "Existing domain" : "VerifyFlow domain") +
        '</small>' + addresses + dnsNotice + dnsRows + webmail + '</article>';
    }).join("");
  }
  ordersEl.addEventListener("click", async event => {
    const button = event.target instanceof Element ? event.target.closest("[data-reveal-mailbox]") : null;
    if (!button || button.disabled) return;
    const mailboxId = button.getAttribute("data-reveal-mailbox") || "";
    const output = [...ordersEl.querySelectorAll("[data-password-for]")]
      .find(element => element.getAttribute("data-password-for") === mailboxId);
    if (!output) return;
    if (!output.hidden) {
      output.textContent = "";
      output.hidden = true;
      button.textContent = "Show password";
      return;
    }
    button.disabled = true;
    button.textContent = "Loading…";
    try {
      const response = await fetch("/api/business-email/password", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ mailboxId })
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 401) {
        window.location.assign("/account.html?returnTo=" + encodeURIComponent("/business-email.html"));
        return;
      }
      if (!response.ok || !data.ok || typeof data.password !== "string") {
        throw new Error(data.error || "Mailbox password could not be retrieved.");
      }
      output.textContent = data.password;
      output.hidden = false;
      button.textContent = "Hide password";
    } catch (error) {
      statusEl.textContent = error.message || "Mailbox password could not be retrieved.";
      button.textContent = "Show password";
    } finally {
      button.disabled = false;
    }
  });

  async function loadOverview() {
    statusEl.textContent = "Loading domains and mailbox details…";
    try {
      const response = await fetch("/api/business-email/overview", {
        credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" }
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 401) {
        statusEl.textContent = "Please sign in to use Business Email.";
        domainSelect.innerHTML = '<option value="">Sign in required</option>';
        ordersEl.innerHTML = '<a href="/account.html?returnTo=' + encodeURIComponent("/business-email.html") + '">Sign in to your VerifyFlow account ↗</a>';
        return;
      }
      if (!response.ok || !data.ok) throw new Error(data.error || "Business Email is temporarily unavailable.");
      overview = data;
      registeredDomains = Array.isArray(data.domains) ? data.domains : [];
      const externalOption = domainTypeSelect.querySelector('option[value="external"]');
      const externalReady = data.externalDomainsAvailable === true;
      if (externalOption) {
        externalOption.disabled = !externalReady;
        externalOption.textContent = externalReady
          ? "Use a domain I already own elsewhere"
          : "Use a domain I already own elsewhere (not available yet)";
      }
      const previouslySelected = domainSelect.value;
      domainSelect.innerHTML = '<option value="">Choose a VerifyFlow domain</option>' +
        registeredDomains.map(item => '<option value="' + esc(item.domain) + '">' + esc(item.domain) + '</option>').join("");
      if (registeredDomains.some(item => item.domain === previouslySelected)) domainSelect.value = previouslySelected;

      const requestedDomain = new URLSearchParams(window.location.search).get("domain") || "";
      if (requestedDomain && !domainTypeSelect.dataset.initialized) {
        const match = registeredDomains.find(item => item.domain.toLowerCase() === requestedDomain.toLowerCase());
        if (match) {
          domainTypeSelect.value = "registered";
          domainSelect.value = match.domain;
        } else {
          domainTypeSelect.value = "external";
          externalDomainInput.value = requestedDomain;
        }
        domainTypeSelect.dataset.initialized = "true";
      }
      if (domainTypeSelect.value === "registered" && !domainSelect.value && !registeredDomains.length && externalDomainInput.value && externalReady) {
        domainTypeSelect.value = "external";
      }
      if (!externalReady && domainTypeSelect.value === "external") {
        domainTypeSelect.value = "registered";
        statusEl.textContent = "Existing-domain Business Email is waiting for its database update. You can use a domain registered through VerifyFlow in the meantime.";
      } else {
        statusEl.textContent = !registeredDomains.length
          ? "No VerifyFlow-registered domains found. You can register a domain through VerifyFlow, then return here for Business Email."
          : "Choose a VerifyFlow domain or bring an existing domain from another registrar.";
      }
      if (!domainTypeSelect.dataset.initialized) domainTypeSelect.dataset.initialized = "true";
      applyDomainMode();
      renderOrders(data.orders || []);
      updatePrice();
    } catch (error) {
      statusEl.textContent = error.message || "Business Email details could not be loaded.";
      checkoutButton.disabled = true;
    }
  }
  const rotateCheckoutKey = () => { activeCheckoutKey = crypto.randomUUID(); };
  quantitySelect.addEventListener("change", () => { rotateCheckoutKey(); renderMailboxes(); });
  domainTypeSelect.addEventListener("change", () => {
    externalDomainChallenge = null;
    externalVerifiedToken = "";
    verificationEl.textContent = "";
    verifyDomainButton.disabled = true;
    issueVerificationButton.disabled = false;
    rotateCheckoutKey();
    applyDomainMode();
  });
  domainSelect.addEventListener("change", () => { rotateCheckoutKey(); updatePrice(); });
  externalDomainInput.addEventListener("input", () => {
    externalDomainChallenge = null;
    externalVerifiedToken = "";
    verificationEl.textContent = "";
    verifyDomainButton.disabled = true;
    issueVerificationButton.disabled = false;
    rotateCheckoutKey();
    updatePrice();
  });
  authorizeDnsInput.addEventListener("change", rotateCheckoutKey);
  issueVerificationButton.addEventListener("click", async () => {
    const domain = externalDomainInput.value.trim();
    if (!domain) {
      verificationEl.textContent = "Enter the domain you already own.";
      return;
    }
    issueVerificationButton.disabled = true;
    verificationEl.textContent = "Generating a secure verification record…";
    try {
      const response = await fetch("/api/business-email/domain-verification", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ action: "issue", domain })
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 401) {
        window.location.assign("/account.html?returnTo=" + encodeURIComponent("/business-email.html"));
        return;
      }
      if (!response.ok || !data.ok || !data.challenge?.token) throw new Error(data.error || "The verification record could not be generated.");
      externalDomainChallenge = data.challenge;
      externalDomainInput.value = data.challenge.domain;
      externalVerifiedToken = "";
      const host = "_verifyflow-business-email";
      verificationEl.innerHTML =
        '<p><strong>Record type:</strong> TXT</p>' +
        '<p><strong>Host / name:</strong> <code>' + esc(host) + '</code></p>' +
        '<p><strong>Full name:</strong> <code>' + esc(data.challenge.recordName) + '</code></p>' +
        '<p><strong>Value:</strong></p><code>' + esc(data.challenge.recordValue) + '</code>' +
        '<p><strong>Expires:</strong> ' + esc(new Date(data.challenge.expiresAt).toLocaleString()) + '</p>' +
        '<p>Add this TXT record at your current DNS provider, wait for DNS to update, then select “Verify domain ownership”.</p>';
      verifyDomainButton.disabled = false;
      updatePrice();
    } catch (error) {
      verificationEl.textContent = error.message || "The verification record could not be generated.";
    } finally {
      issueVerificationButton.disabled = false;
    }
  });
  verifyDomainButton.addEventListener("click", async () => {
    if (!externalDomainChallenge?.token) {
      verificationEl.textContent = "Generate a verification record first.";
      return;
    }
    verifyDomainButton.disabled = true;
    verificationEl.textContent = "Checking the TXT record…";
    try {
      const response = await fetch("/api/business-email/domain-verification", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          action: "verify",
          domain: externalDomainChallenge.domain,
          token: externalDomainChallenge.token
        })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok || data.verified !== true) throw new Error(data.error || "Domain ownership could not be verified.");
      externalVerifiedToken = externalDomainChallenge.token;
      verificationEl.textContent = "Domain ownership verified. You can now configure your mailboxes and continue to checkout. Email DNS records will be shown after mailbox setup.";
      rotateCheckoutKey();
      updatePrice();
    } catch (error) {
      verificationEl.textContent = error.message || "Domain ownership could not be verified yet.";
      verifyDomainButton.disabled = false;
    }
  });
  mailboxesEl.addEventListener("input", rotateCheckoutKey);
  document.getElementById("vf-mail-country").addEventListener("input", rotateCheckoutKey);
  document.getElementById("vf-mail-payment").addEventListener("change", rotateCheckoutKey);
  applyDomainMode();
  renderMailboxes();
  checkoutButton.addEventListener("click", async () => {
    const domain = selectedDomain();
    if (!overview?.priceConfigured || !overview?.checkoutConfigured || !domain || checkoutButton.disabled) return;
    const boxes = [...mailboxesEl.querySelectorAll(".vf-mail-mailbox")].map(row => ({
      prefix: row.querySelector("[data-prefix]").value.trim(),
      displayName: row.querySelector("[data-name]").value.trim(),
      password: row.querySelector("[data-password]").value
    }));
    const used = new Set();
    for (const [index, box] of boxes.entries()) {
      const prefix = box.prefix.toLowerCase();
      if (!/^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/.test(prefix) || prefix.includes("..") || used.has(prefix)) {
        statusEl.textContent = "Check mailbox " + (index + 1) + ": prefixes must be valid and unique.";
        return;
      }
      used.add(prefix);
      if (box.displayName.length < 2 || box.displayName.length > 80 ||
          box.password.length < 12 || box.password.length > 128 || /\s/.test(box.password) ||
          !/[a-z]/.test(box.password) || !/[A-Z]/.test(box.password) ||
          !/[0-9]/.test(box.password) || !/[^A-Za-z0-9]/.test(box.password)) {
        statusEl.textContent = "Check mailbox " + (index + 1) + ": enter a valid display name and a strong password (12+ characters, uppercase, lowercase, number and symbol).";
        return;
      }
    }
    const country = document.getElementById("vf-mail-country").value.trim();
    if (country.length < 2 || country.length > 80) {
      statusEl.textContent = "Enter the country used for your billing address.";
      return;
    }
    checkoutButton.disabled = true;
    checkoutButton.textContent = "Preparing secure checkout…";
    statusEl.textContent = "Creating your order. VerifyFlow will attempt automatic Openprovider setup first; if that cannot be completed, your paid order will be sent to the manual fulfilment queue.";
    try {
      const response = await fetch("/api/orders/create", {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          productType: "business_email",
          provider: "openprovider",
          domain,
          domainVerificationToken: domainTypeSelect.value === "external" ? externalVerifiedToken : "",
          authorizeNameSiloDns: domainTypeSelect.value === "registered" && authorizeDnsInput.checked,
          mailboxes: boxes,
          paymentMethod: "wallet",
          billingCountry: country,
          checkoutKey: activeCheckoutKey,
          expectedPriceCents: Number(priceKey)
        })
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 401) {
        window.location.assign("/account.html?returnTo=" + encodeURIComponent("/business-email.html"));
        return;
      }
      if (!response.ok || !data.ok) throw new Error(data.error || "Secure checkout could not be prepared.");
      if (data.walletPaid === true) {
        rotateCheckoutKey();
        await loadOverview();
        statusEl.textContent = "Order " + (data.orderNumber || "") +
          " created and paid from your VerifyFlow wallet. Open My Account to track automatic setup or manual fulfilment.";
        return;
      }
      if (!data.checkoutUrl) throw new Error("The payment provider did not return a checkout link.");
      statusEl.textContent = "Order " + (data.orderNumber || "") + " created. Continue to the secure payment page.";
      window.location.assign(data.checkoutUrl);
    } catch (error) {
      statusEl.textContent = error.message || "Secure checkout could not be prepared.";
    } finally {
      updatePrice();
      checkoutButton.textContent = "Continue to secure checkout";
    }
  });

  loadOverview();
  setInterval(() => {
    if (document.visibilityState === "visible" && overview) loadOverview();
  }, 30000);
})();
