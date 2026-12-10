"use strict";
// Reseller API key on the account page.
(() => {
  const value = document.getElementById("api-key-value");
  const create = document.getElementById("api-key-create");
  const revoke = document.getElementById("api-key-revoke");
  const note = document.getElementById("api-key-note");
  const message = document.getElementById("api-key-message");
  if (!value || !create) return;
  const call = async (method) => {
    const r = await fetch("/api/account/api-key", { method, credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.ok) throw new Error(d.error || "Please try again.");
    return d;
  };
  const show = d => {
    revoke.hidden = !d.hasKey;
    create.textContent = d.hasKey ? "Create a new key" : "Create API key";
    if (d.key) {
      value.value = d.key;
      note.textContent = "Copy this key now: for your safety it is shown only once. Creating a new key stops the old one.";
    } else {
      value.value = d.hasKey ? "vfk_••••••••••••" + d.hint : "";
      note.textContent = d.hasKey
        ? "Your key ends in " + d.hint + (d.lastUsedAt ? " · last used " + new Date(d.lastUsedAt).toLocaleString() : " · not used yet") + ". Keep it secret: anyone with it can spend your wallet balance."
        : "You need at least $15 in your wallet to create a key. Keep it secret: anyone with it can spend your wallet balance.";
    }
  };
  async function load() {
    try { show(await call("GET")); message.textContent = ""; } catch (e) { message.textContent = e.message; }
  }
  create.addEventListener("click", async () => {
    if (revoke.hidden === false && !window.confirm("Create a new key? Your old key will stop working straight away.")) return;
    create.disabled = true;
    try { show(await call("POST")); message.textContent = "New API key created."; } catch (e) { message.textContent = e.message; }
    create.disabled = false;
  });
  revoke.addEventListener("click", async () => {
    if (!window.confirm("Revoke your API key? Panels using it will stop working.")) return;
    try { show(await call("DELETE")); message.textContent = "API key revoked."; } catch (e) { message.textContent = e.message; }
  });
  window.VerifyFlowApiKey = { load };
})();
