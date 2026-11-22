"use strict";
(() => {
  const connect = document.getElementById("bitcall-webcall-connect");
  const disconnect = document.getElementById("bitcall-webcall-disconnect");
  const status = document.getElementById("bitcall-webcall-status");
  const mount = document.getElementById("bitcall-webcall-mount");
  if (!connect || !disconnect || !status || !mount) return;

  let scriptPromise = null;
  let connected = false;

  function setStatus(message, isError) {
    status.textContent = message;
    status.classList.toggle("readiness-warn", !!isError);
    status.classList.toggle("readiness-good", !isError && connected);
  }

  function loadScript() {
    if (window.BitcallWebphone) return Promise.resolve();
    if (scriptPromise) return scriptPromise;
    scriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://apps.bitcall.io/webphone/loader.js";
      script.async = true;
      script.onload = () => window.BitcallWebphone ? resolve() : reject(new Error("Bitcall WebPhone did not initialise."));
      script.onerror = () => reject(new Error("The Bitcall WebPhone script could not be loaded."));
      document.head.appendChild(script);
    });
    return scriptPromise;
  }

  connect.addEventListener("click", async () => {
    connect.disabled = true;
    setStatus("Checking administrator access and WebPhone configuration…", false);
    try {
      const response = await fetch("/api/admin/webcall-config", {
        credentials: "same-origin",
        cache: "no-store",
        headers: { Accept: "application/json" }
      });
      const config = await response.json().catch(() => ({}));
      if (!response.ok || !config.ok) throw new Error(config.error || "WebCall access could not be verified.");
      if (!config.configured) {
        throw new Error("WebCall is not configured yet. Add BITCALL_WEBPHONE_EMBED_KEY and BITCALL_WEBPHONE_SIP_DOMAIN to Vercel Production. Use a dedicated WebPhone embed key—not the Bitcall API secret—and restrict it to verifyflow.us.ci where Bitcall supports origin allowlisting.");
      }
      await loadScript();
      if (connected) return;
      window.BitcallWebphone.init({
        key: config.key,
        sip: config.sip,
        phoneSelectors: [],
        interceptTelLinks: false,
        behavior: {
          host: { mode: "confirm" },
          sessionRestore: "auto",
          theme: { start: "system" }
        }
      });
      connected = true;
      disconnect.disabled = false;
      setStatus("WebPhone initialised. Allow microphone access when your browser asks. Calls use your Bitcall account and may be chargeable.", false);
      if (typeof window.BitcallWebphone.on === "function") {
        ["registered", "callStarted", "callIncoming", "callAnswered", "callEnded"].forEach(eventName => {
          window.BitcallWebphone.on(eventName, data => {
            const detail = data && typeof data === "object" ? data : {};
            if (eventName === "registered") setStatus("WebPhone is registered and ready.", false);
            if (eventName === "callStarted") setStatus("Call started. Check the Bitcall panel for live status.", false);
            if (eventName === "callIncoming") setStatus("Incoming call detected.", false);
            if (eventName === "callAnswered") setStatus("Call connected.", false);
            if (eventName === "callEnded") {
              const seconds = Number(detail.duration);
              setStatus(Number.isFinite(seconds) && seconds >= 0
                ? "Call ended · Duration " + Math.floor(seconds) + " seconds. This page does not deduct wallet funds."
                : "Call ended. This page does not deduct wallet funds.", false);
            }
          });
        });
      }
      mount.innerHTML = '<div class="muted">If the phone does not appear, check that the embed key is enabled for this domain and that microphone access is allowed in your browser.</div>';
    } catch (error) {
      setStatus(error.message || "WebCall could not be started.", true);
    } finally {
      connect.disabled = false;
    }
  });

  disconnect.addEventListener("click", () => {
    // The published embed interface does not document a destroy/logout method.
    // Do not call guessed SDK methods or claim the SIP session has ended.
    setStatus("The widget has no documented disconnect method in the integration guide. Close the phone using its own controls and sign out of the Bitcall session there.", true);
    disconnect.disabled = true;
  });
})();
