// VerifyFlow Christmas theme (December only — loaded by vf-xmas-loader.js).
// Festive ribbon with a live countdown, string lights, a Santa hat on the logo, snowfall,
// a Christmas slideshow and "Christmas picks" on the home page, a snowy village above the
// footer, a Christmas card to open, a sleigh fly-by and a Christmas favicon.
// Every link points to a real VerifyFlow service; no prices or offers are invented here.
(() => {
  "use strict";
  if (window.__vfXmasRan) return;
  window.__vfXmasRan = true;

  const doc = document;
  const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const store = {
    get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} },
    sget: k => { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
    sset: (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) {} }
  };
  const LAGOS = 60 * 60 * 1000;
  const lagosNow = () => new Date(Date.now() + LAGOS);
  const YEAR = lagosNow().getUTCFullYear();
  const XMAS = Date.UTC(YEAR, 11, 25) - LAGOS;      // 25 December, 00:00 Lagos
  const BOXING = Date.UTC(YEAR, 11, 26) - LAGOS;    // 26 December, 00:00 Lagos
  const NEW_YEAR = Date.UTC(YEAR + 1, 0, 1) - LAGOS; // 1 January, 00:00 Lagos
  const el = (tag, cls, html) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const pad = n => (n < 10 ? "0" : "") + n;
  let fxOn = !reduce && store.get("vf_xmas_fx") !== "off";
  const fxListeners = [];
  const onFx = fn => fxListeners.push(fn);
  const setFx = on => { fxOn = on; store.set("vf_xmas_fx", on ? "on" : "off"); doc.documentElement.classList.toggle("vfx-still", !on); fxListeners.forEach(fn => { try { fn(on); } catch (e) {} }); };
  doc.documentElement.classList.toggle("vfx-still", !fxOn);

  const isHome = () => !!doc.querySelector(".vf-service-slideshow");
  const header = () => doc.querySelector(".vf-store-header, .vf-mini-header, body > header, header");

  /* ================================================================ */
  /* Small SVG kit                                                    */
  /* ================================================================ */
  let uid = 0;
  const id = p => "vfx" + p + (++uid);
  const star5 = (cx, cy, R, r) => { let p = ""; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r : R; p += (i ? "L" : "M") + (cx + Math.cos(a) * rr).toFixed(1) + " " + (cy + Math.sin(a) * rr).toFixed(1); } return p + "Z"; };
  const spark = (x, y, s, d) => `<path class="vfx-tw" style="animation-delay:${d}s" d="M${x} ${y - s}Q${x + s * .16} ${y - s * .16} ${x + s} ${y}Q${x + s * .16} ${y + s * .16} ${x} ${y + s}Q${x - s * .16} ${y + s * .16} ${x - s} ${y}Q${x - s * .16} ${y - s * .16} ${x} ${y - s}Z" fill="#fff6d0"/>`;
  const BALL = { red: ["#ff6b6b", "#c8102e", "#6d0614"], gold: ["#fff1a8", "#f6b73c", "#8a5a00"], lime: ["#f1ffb0", "#c8f000", "#5f7400"], snow: ["#ffffff", "#dfe9f2", "#8aa0b4"], pine: ["#7fe0a4", "#1f8a4c", "#0b3d21"] };
  function ballDefs() {
    return Object.keys(BALL).map(k => `<radialGradient id="vfxb-${k}" cx="35%" cy="30%" r="75%"><stop offset="0" stop-color="${BALL[k][0]}"/><stop offset=".5" stop-color="${BALL[k][1]}"/><stop offset="1" stop-color="${BALL[k][2]}"/></radialGradient>`).join("");
  }
  const ball = (x, y, r, c) => `<g><line x1="${x}" y1="${y - r - 7}" x2="${x}" y2="${y - r}" stroke="#d9c58a" stroke-width="1.6"/><rect x="${x - r * .28}" y="${y - r - 3}" width="${r * .56}" height="5" rx="1.5" fill="#e8cf7a"/><circle cx="${x}" cy="${y}" r="${r}" fill="url(#vfxb-${c})"/><ellipse cx="${x - r * .35}" cy="${y - r * .38}" rx="${r * .28}" ry="${r * .17}" fill="#fff" opacity=".55" transform="rotate(-30 ${x - r * .35} ${y - r * .38})"/></g>`;
  function gift(x, y, w, h, box, rib, shade) {
    const lid = Math.max(10, h * .22);
    return `<g><rect x="${x}" y="${y + lid}" width="${w}" height="${h - lid}" rx="5" fill="${box}"/><rect x="${x}" y="${y + lid}" width="${w}" height="${h - lid}" rx="5" fill="url(#vfxshade)" opacity=".55"/>` +
      `<rect x="${x - 5}" y="${y}" width="${w + 10}" height="${lid}" rx="4" fill="${shade || box}"/><rect x="${x + w / 2 - w * .09}" y="${y}" width="${w * .18}" height="${h}" fill="${rib}"/>` +
      `<rect x="${x}" y="${y + lid + (h - lid) * .45}" width="${w}" height="${Math.max(6, h * .1)}" fill="${rib}" opacity=".9"/>` +
      `<path d="M${x + w / 2} ${y}C${x + w / 2 - w * .38} ${y - h * .42} ${x + w / 2 - w * .5} ${y + 2} ${x + w / 2} ${y}C${x + w / 2 + w * .5} ${y + 2} ${x + w / 2 + w * .38} ${y - h * .42} ${x + w / 2} ${y}Z" fill="${rib}"/>` +
      `<circle cx="${x + w / 2}" cy="${y}" r="${Math.max(4, w * .06)}" fill="${rib}"/><circle cx="${x + w / 2 - 1.5}" cy="${y - 1.5}" r="${Math.max(1.5, w * .02)}" fill="#fff" opacity=".6"/></g>`;
  }
  const qpt = (a, c, b, t) => [(1 - t) * (1 - t) * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0], (1 - t) * (1 - t) * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1]];
  function bulbsAlong(a, c, b, n, r, offset) {
    const cols = ["#ff4d5e", "#ffd25e", "#c8f000", "#7fd4ff", "#ffffff"];
    let s = `<path d="M${a[0]} ${a[1]}Q${c[0]} ${c[1]} ${b[0]} ${b[1]}" fill="none" stroke="#244c33" stroke-width="2"/>`;
    for (let i = 0; i < n; i++) { const p = qpt(a, c, b, (i + .5) / n), col = cols[(i + offset) % cols.length];
      s += `<circle class="vfx-bulb" style="animation-delay:${((i * 0.37 + offset) % 2).toFixed(2)}s;--c:${col}" cx="${p[0].toFixed(1)}" cy="${(p[1] + 3).toFixed(1)}" r="${r}" fill="${col}"/>`; }
    return s;
  }
  function snowCap(a, c, b, n, r) {
    let s = "";
    for (let i = 0; i <= n; i++) { const p = qpt(a, c, b, i / n); s += `<circle cx="${p[0].toFixed(1)}" cy="${(p[1] - 2).toFixed(1)}" r="${(r * (.75 + .5 * ((i * 7) % 5) / 5)).toFixed(1)}" fill="#f4f8fb"/>`; }
    return s;
  }
  const commonDefs = () => `<defs>${ballDefs()}<linearGradient id="vfxshade" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".25"/><stop offset=".5" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".35"/></linearGradient>` +
    `<radialGradient id="vfxglow" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#ffd76a" stop-opacity=".55"/><stop offset=".45" stop-color="#c8f000" stop-opacity=".16"/><stop offset="1" stop-color="#c8f000" stop-opacity="0"/></radialGradient>` +
    `<linearGradient id="vfxpine" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3fae62"/><stop offset="1" stop-color="#0d4524"/></linearGradient>` +
    `<linearGradient id="vfxred" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff5262"/><stop offset="1" stop-color="#a80d22"/></linearGradient>` +
    `<linearGradient id="vfxgold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff0a6"/><stop offset="1" stop-color="#e0a12a"/></linearGradient>` +
    `<linearGradient id="vfxsnowg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#cfdde8"/></linearGradient></defs>`;
  const ground = (cx, cy, rx, ry) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="url(#vfxsnowg)"/><ellipse cx="${cx}" cy="${cy - ry * .25}" rx="${rx * .8}" ry="${ry * .45}" fill="#fff" opacity=".65"/>`;
  const svg = (inner, vb = "0 0 520 440") => `<svg viewBox="${vb}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">${commonDefs()}${inner}</svg>`;

  /* ---------------- slide artwork ---------------- */
  function artTree() {
    let s = `<circle cx="260" cy="200" r="210" fill="url(#vfxglow)"/>` + ground(260, 398, 236, 30);
    s += `<rect x="246" y="338" width="28" height="44" rx="4" fill="#6b3f1f"/>`;
    const tiers = [[[112, 335], [260, 372], [408, 335], 185], [[150, 250], [260, 280], [370, 250], 118], [[184, 172], [260, 194], [336, 172], 62]];
    tiers.forEach(([a, c, b, top]) => {
      s += `<path d="M260 ${top}L${a[0]} ${a[1]}Q${c[0]} ${c[1]} ${b[0]} ${b[1]}Z" fill="url(#vfxpine)"/>`;
      s += `<path d="M260 ${top}L${a[0] + 28} ${a[1] - 8}Q260 ${c[1] - 26} 260 ${top}" fill="#ffffff" opacity=".06"/>`;
      s += snowCap(a, c, b, 18, 8);
    });
    s += bulbsAlong([132, 300], [270, 350], [392, 296], 15, 5.5, 0) + bulbsAlong([168, 222], [262, 262], [352, 218], 11, 5, 2) + bulbsAlong([196, 150], [262, 176], [322, 146], 8, 4.5, 4);
    [[205, 318, 13, "red"], [318, 324, 14, "gold"], [262, 300, 12, "lime"], [190, 240, 11, "gold"], [330, 236, 12, "red"], [246, 228, 10, "snow"], [228, 160, 10, "red"], [292, 162, 9, "lime"], [355, 310, 11, "snow"], [160, 312, 10, "lime"]]
      .forEach(([x, y, r, c]) => { s += ball(x, y, r, c); });
    s += `<g class="vfx-star"><circle cx="260" cy="58" r="44" fill="url(#vfxglow)"/><path d="${star5(260, 58, 30, 13)}" fill="url(#vfxgold)" stroke="#fff3c4" stroke-width="2"/></g>`;
    s += gift(118, 338, 74, 58, "#c8102e", "#ffd25e", "#e0283f") + gift(318, 350, 92, 48, "#b6dc00", "#c8102e", "#c8f000") + gift(212, 362, 58, 40, "#f4f8fb", "#1f8a4c", "#ffffff") + gift(392, 372, 44, 30, "#f6b73c", "#c8102e");
    s += spark(96, 120, 12, 0) + spark(430, 90, 9, .8) + spark(450, 220, 7, 1.6) + spark(70, 250, 8, 2.2) + spark(380, 170, 6, 1.1);
    return svg(s);
  }
  function artPhone() {
    let s = `<circle cx="260" cy="215" r="200" fill="url(#vfxglow)"/>` + ground(260, 405, 200, 22);
    s += `<g class="vfx-float"><rect x="168" y="38" width="196" height="356" rx="36" fill="#0d1110" stroke="#46504c" stroke-width="5"/><rect x="180" y="50" width="172" height="332" rx="28" fill="#131917"/>`;
    s += `<rect x="236" y="58" width="60" height="14" rx="7" fill="#000"/>`;
    s += `<text x="196" y="102" font-size="13" font-weight="800" fill="#eef2f0" font-family="Inter,Arial">VerifyFlow</text><rect x="292" y="89" width="46" height="18" rx="9" fill="none" stroke="#c8f000" stroke-width="1.5"/><text x="315" y="102" font-size="9" font-weight="800" fill="#c8f000" text-anchor="middle" font-family="Inter,Arial">WALLET</text>`;
    s += `<rect x="194" y="120" width="144" height="92" rx="16" fill="#1d2b0c" stroke="#c8f000" stroke-width="2"/><text x="226" y="140" font-size="9" font-weight="800" fill="#e2ff5c" letter-spacing="1.2" font-family="Inter,Arial">CODE RECEIVED</text>`;
    s += `<text x="279" y="185" font-size="30" font-weight="800" fill="#fff" text-anchor="middle" letter-spacing="2" font-family="Inter,Arial">482 913</text>`;
    [252, 288, 324].forEach((y, i) => { s += `<rect x="194" y="${y}" width="144" height="28" rx="10" fill="#1a201e"/><circle cx="210" cy="${y + 14}" r="8" fill="${["#25d366", "#2aabee", "#ffffff"][i]}"/><rect x="224" y="${y + 10}" width="${[56, 62, 48][i]}" height="8" rx="4" fill="#3a4441"/><circle cx="324" cy="${y + 14}" r="7" fill="#43d36b"/><path d="M320.5 ${y + 14}l2.5 2.5 4.5-5" stroke="#06210f" stroke-width="2" fill="none" stroke-linecap="round"/>`; });
    s += `<rect x="196" y="38" width="20" height="356" fill="url(#vfxred)" opacity=".95"/><rect x="168" y="222" width="196" height="20" fill="url(#vfxred)" opacity=".95"/>`;
    s += `<path d="M206 230C165 184 145 220 175 238C185 244 197 238 206 230Z" fill="#e0283f" stroke="#8d0b1d" stroke-width="2"/><path d="M206 230C247 184 267 220 237 238C227 244 215 238 206 230Z" fill="#e0283f" stroke="#8d0b1d" stroke-width="2"/>`;
    s += `<path d="M201 242L185 284L197 278L201 290Z" fill="#c8102e"/><path d="M211 242L229 282L217 277L211 290Z" fill="#c8102e"/><circle cx="206" cy="236" r="11" fill="#ff5262" stroke="#8d0b1d" stroke-width="2"/></g>`;
    s += `<g class="vfx-swing" style="transform-origin:404px 128px"><line x1="364" y1="128" x2="404" y2="128" stroke="#e8cf7a" stroke-width="2"/><g transform="rotate(12 404 128)"><path d="M404 112h72l16 16-16 16h-72z" fill="#fff8e6"/><circle cx="414" cy="128" r="4" fill="#d6c08a"/><text x="448" y="133" font-size="13" font-weight="800" fill="#a80d22" text-anchor="middle" font-family="Inter,Arial">For you</text></g></g>`;
    const chips = [[54, 120, "WhatsApp", "#25d366"], [40, 210, "Telegram", "#2aabee"], [58, 300, "Google", "#ffffff"]];
    chips.forEach(([x, y, t, c], i) => { s += `<g class="vfx-bob" style="animation-delay:${i * .6}s"><rect x="${x}" y="${y}" width="112" height="38" rx="19" fill="#151b19" stroke="#c8f00066" stroke-width="1.5"/><circle cx="${x + 19}" cy="${y + 19}" r="10" fill="${c}"/><text x="${x + 35}" y="${y + 24}" font-size="12.5" font-weight="700" fill="#eef2f0" font-family="Inter,Arial">${t}</text><path d="M${x + 92} ${y + 19}l4 4 7-8" stroke="#c8f000" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>`; });
    s += spark(440, 60, 10, .3) + spark(110, 70, 8, 1.2) + spark(460, 300, 7, 2);
    return svg(s);
  }
  function artGlobe() {
    let s = `<circle cx="260" cy="200" r="205" fill="url(#vfxglow)"/>`;
    s += `<defs><radialGradient id="vfxglass" cx="38%" cy="30%" r="75%"><stop offset="0" stop-color="#2d5a46"/><stop offset=".7" stop-color="#0f2a1e"/><stop offset="1" stop-color="#08170f"/></radialGradient><clipPath id="vfxgclip"><circle cx="260" cy="190" r="146"/></clipPath></defs>`;
    s += `<path d="M150 318h220l-22 70H172z" fill="url(#vfxred)"/><rect x="140" y="306" width="240" height="22" rx="8" fill="url(#vfxgold)"/><rect x="168" y="352" width="184" height="8" rx="4" fill="#ffd25e" opacity=".7"/>`;
    s += `<circle cx="260" cy="190" r="150" fill="url(#vfxglass)" stroke="#c9e4d6" stroke-opacity=".45" stroke-width="4"/><g clip-path="url(#vfxgclip)">`;
    s += `<ellipse cx="260" cy="320" rx="190" ry="70" fill="#eef4f8"/>`;
    s += `<path d="M180 262h50v-30l-25-20-25 20z" fill="#2a3b33"/><path d="M175 234l30-26 30 26" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round"/><rect x="190" y="240" width="12" height="12" fill="#ffd76a"/><rect x="210" y="240" width="12" height="12" fill="#ffd76a"/>`;
    s += `<path d="M268 268h70v-44l-35-28-35 28z" fill="#3b2a22"/><path d="M262 228l41-34 41 34" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round"/><rect x="282" y="236" width="14" height="14" fill="#ffd76a"/><rect x="310" y="236" width="14" height="14" fill="#ffd76a"/><rect x="296" y="252" width="14" height="16" fill="#c8102e"/>`;
    s += `<path d="M360 270l-18 0 18-30-12 0 14-26-10 0 16-26 16 26-10 0 14 26-12 0 18 30-18 0z" fill="#1f8a4c"/><path d="M146 268l-12 0 12-22-8 0 10-20 10 20-8 0 12 22-12 0z" fill="#1f8a4c"/>`;
    for (let i = 0; i < 26; i++) { const x = 130 + (i * 53) % 260, y = 60 + (i * 37) % 200; s += `<circle class="vfx-fall" style="animation-delay:${(i * .31 % 4).toFixed(2)}s;animation-duration:${(3.5 + (i % 5) * .5).toFixed(1)}s" cx="${x}" cy="${y}" r="${1.5 + (i % 3)}" fill="#fff" opacity=".9"/>`; }
    s += `</g><ellipse cx="205" cy="110" rx="52" ry="26" fill="#fff" opacity=".10" transform="rotate(-30 205 110)"/>`;
    s += `<path id="vfxorbit" d="M100 190a160 52 0 1 0 320 0a160 52 0 1 0 -320 0" fill="none" stroke="#c8f000" stroke-opacity=".35" stroke-width="2" stroke-dasharray="4 8"/>`;
    s += `<g class="vfx-plane"><path d="M-14 0l10-3 4-12 5 0-2 11 13-4 4-7 4 0-2 9 2 9-4 0-4-7-13-4 2 11-5 0-4-12-10-3z" fill="#fff" transform="rotate(90)"/><animateMotion dur="9s" repeatCount="indefinite" rotate="auto"><mpath href="#vfxorbit"/></animateMotion></g>`;
    const tags = [[42, 70, "+44", "UK", -10], [420, 64, "+1", "US", 9], [438, 300, "+234", "NG", -6]];
    tags.forEach(([x, y, n, c, r], i) => { s += `<g class="vfx-swing" style="transform-origin:${x + 30}px ${y - 26}px;animation-delay:${i * .7}s"><line x1="${x + 30}" y1="${y - 26}" x2="${x + 30}" y2="${y}" stroke="#e8cf7a" stroke-width="2"/><g transform="rotate(${r} ${x + 30} ${y + 22})"><rect x="${x}" y="${y}" width="66" height="52" rx="10" fill="#fff8e6"/><circle cx="${x + 33}" cy="${y + 9}" r="3.5" fill="#d6c08a"/><text x="${x + 33}" y="${y + 33}" font-size="17" font-weight="800" fill="#1b2420" text-anchor="middle" font-family="Inter,Arial">${n}</text><text x="${x + 33}" y="${y + 46}" font-size="9" font-weight="800" fill="#a80d22" text-anchor="middle" letter-spacing="1" font-family="Inter,Arial">${c}</text></g></g>`; });
    return svg(s);
  }
  function artShop() {
    let s = `<circle cx="260" cy="210" r="210" fill="url(#vfxglow)"/>` + ground(260, 400, 240, 26);
    s += `<rect x="104" y="110" width="312" height="276" rx="10" fill="#18211d"/><rect x="104" y="110" width="312" height="276" rx="10" fill="url(#vfxshade)" opacity=".4"/>`;
    s += snowCap([96, 112], [260, 98], [424, 112], 26, 11);
    for (let i = 0; i < 9; i++) { const x = 104 + i * 34.7; s += `<path d="M${x} 150h34.7v26a17.35 17.35 0 0 1 -34.7 0z" fill="${i % 2 ? "#f4f8fb" : "#c8102e"}"/>`; }
    s += `<rect x="98" y="142" width="324" height="12" rx="4" fill="#0e1412"/>`;
    s += bulbsAlong([104, 132], [260, 150], [416, 132], 14, 5, 1);
    s += `<rect x="132" y="206" width="180" height="128" rx="10" fill="#0b0f0e" stroke="#c8f000" stroke-opacity=".55" stroke-width="2"/><rect x="132" y="206" width="180" height="20" rx="10" fill="#1c2421"/><circle cx="146" cy="216" r="3.5" fill="#ff5f57"/><circle cx="158" cy="216" r="3.5" fill="#febc2e"/><circle cx="170" cy="216" r="3.5" fill="#28c840"/>`;
    s += `<rect x="182" y="210" width="118" height="12" rx="6" fill="#0b0f0e"/><text x="241" y="219.5" font-size="8.5" font-weight="700" fill="#c8f000" text-anchor="middle" font-family="Inter,Arial">yourbusiness.com</text>`;
    s += `<rect x="146" y="238" width="96" height="12" rx="4" fill="#eef2f0"/><rect x="146" y="256" width="70" height="8" rx="4" fill="#4a5652"/><rect x="146" y="274" width="54" height="18" rx="9" fill="#c8f000"/><rect x="250" y="236" width="50" height="58" rx="8" fill="#22302a"/><path d="M262 282l10-14 8 9 6-6 8 11z" fill="#c8f000" opacity=".7"/><rect x="146" y="304" width="154" height="20" rx="6" fill="#1a2220"/>`;
    s += `<rect x="330" y="206" width="66" height="180" rx="8" fill="#5a2a14"/><rect x="336" y="212" width="54" height="168" rx="5" fill="#6d351b"/><circle cx="381" cy="300" r="4" fill="#ffd25e"/>`;
    s += `<circle cx="363" cy="250" r="22" fill="none" stroke="#1f8a4c" stroke-width="10"/><circle cx="363" cy="250" r="22" fill="none" stroke="#3fae62" stroke-width="4" stroke-dasharray="3 5"/>` +
      [[350, 236], [378, 240], [372, 266], [348, 262], [363, 229]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.2" fill="#ff4d5e"/>`).join("") + `<path d="M356 272l7-6 7 6-3 12-4-6-4 6z" fill="#c8102e"/>`;
    s += `<g class="vfx-neon"><rect x="236" y="176" width="66" height="22" rx="6" fill="#0b0f0e" stroke="#c8f000" stroke-width="2"/><text x="269" y="192" font-size="12" font-weight="900" fill="#e2ff5c" text-anchor="middle" letter-spacing="2" font-family="Inter,Arial">OPEN</text></g>`;
    s += `<path d="M450 384l-26 0 26-40-16 0 20-34-13 0 22-36 22 36-13 0 20 34-16 0 26 40-26 0z" fill="url(#vfxpine)" transform="translate(-24 0) scale(.92) translate(30 30)"/>`;
    const chips = [[20, 196, "Website"], [16, 262, "Domain"], [30, 328, "Business email"]];
    chips.forEach(([x, y, t], i) => { const w = 20 + t.length * 7.4; s += `<g class="vfx-bob" style="animation-delay:${i * .5}s"><rect x="${x}" y="${y}" width="${w}" height="32" rx="16" fill="#151b19" stroke="#c8f00066" stroke-width="1.5"/><text x="${x + w / 2}" y="${y + 21}" font-size="12.5" font-weight="700" fill="#eef2f0" text-anchor="middle" font-family="Inter,Arial">${t}</text></g>`; });
    s += spark(470, 70, 10, .4) + spark(60, 110, 8, 1.4);
    return svg(s);
  }
  function artSocial() {
    let s = `<circle cx="260" cy="230" r="210" fill="url(#vfxglow)"/>`;
    s += `<path d="M20 46C120 70 400 70 500 46" fill="none" stroke="#2b5a3b" stroke-width="12" stroke-linecap="round"/>`;
    for (let i = 0; i < 26; i++) { const x = 24 + i * 18.6, y = 46 + Math.sin(i / 25 * Math.PI) * 18; s += `<path d="M${x} ${y}l-10 12M${x} ${y}l10 12M${x} ${y}l-8 -10M${x} ${y}l8 -10" stroke="${i % 2 ? "#2f8a52" : "#1f6b3e"}" stroke-width="3.5" stroke-linecap="round"/>`; }
    s += bulbsAlong([24, 56], [260, 92], [496, 56], 16, 4.5, 3);
    const icons = {
      heart: (x, y) => `<path d="M${x} ${y + 14}C${x - 26} ${y - 2} ${x - 18} ${y - 24} ${x} ${y - 10}C${x + 18} ${y - 24} ${x + 26} ${y - 2} ${x} ${y + 14}Z" fill="#fff"/>`,
      play: (x, y) => `<rect x="${x - 22}" y="${y - 15}" width="44" height="30" rx="9" fill="#fff"/><path d="M${x - 6} ${y - 8}l15 8-15 8z" fill="#c8102e"/>`,
      user: (x, y) => `<circle cx="${x - 5}" cy="${y - 8}" r="8" fill="#0b1f12"/><path d="M${x - 21} ${y + 14}a16 13 0 0 1 32 0z" fill="#0b1f12"/><path d="M${x + 14} ${y - 6}v14M${x + 7} ${y + 1}h14" stroke="#0b1f12" stroke-width="4" stroke-linecap="round"/>`,
      star: (x, y) => `<path d="${star5(x, y, 18, 8)}" fill="#7a4b00"/>`,
      like: (x, y) => `<path d="M${x - 16} ${y - 2}h8v18h-8z M${x - 6} ${y - 2}l8-16c6 0 8 4 6 10l-2 6h12c4 0 6 4 5 7l-4 12c-1 3-3 4-6 4h-19z" fill="#fff"/>`
    };
    const orns = [[96, 160, 40, "red", "heart"], [196, 220, 46, "gold", "star"], [312, 180, 44, "lime", "user"], [420, 236, 42, "red", "play"], [258, 330, 36, "pine", "like"]];
    orns.forEach(([x, y, r, c, ic], i) => {
      s += `<g class="vfx-swing" style="transform-origin:${x}px 60px;animation-delay:${(i * .45).toFixed(2)}s"><line x1="${x}" y1="60" x2="${x}" y2="${y - r - 6}" stroke="#d9c58a" stroke-width="1.6"/><rect x="${x - r * .3}" y="${y - r - 8}" width="${r * .6}" height="9" rx="2.5" fill="#e8cf7a"/>` +
        `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#vfxb-${c})"/><path d="M${x - r} ${y + 4}Q${x} ${y + 16} ${x + r} ${y + 4}" stroke="#fff" stroke-opacity=".35" stroke-width="3" fill="none"/>${icons[ic](x, y)}` +
        `<ellipse cx="${x - r * .4}" cy="${y - r * .45}" rx="${r * .25}" ry="${r * .14}" fill="#fff" opacity=".5" transform="rotate(-30 ${x - r * .4} ${y - r * .45})"/></g>`;
    });
    s += spark(470, 330, 10, .2) + spark(60, 300, 9, 1.0) + spark(360, 380, 7, 1.7) + spark(150, 390, 6, 2.3);
    return svg(s);
  }
  function artShare() {
    let s = `<circle cx="260" cy="230" r="210" fill="url(#vfxglow)"/>` + ground(260, 398, 230, 26);
    s += gift(70, 250, 150, 140, "#c8102e", "#ffd25e", "#e0283f") + gift(300, 270, 150, 120, "#c8f000", "#c8102e", "#d8ff3c");
    s += `<path id="vfxarc" d="M150 230C190 90 330 90 375 250" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="3" stroke-dasharray="6 9"/>`;
    s += `<g><path d="M0 7C-15 -3 -10 -16 0 -8C10 -16 15 -3 0 7Z" fill="#ff5262"/><animateMotion dur="3.2s" repeatCount="indefinite"><mpath href="#vfxarc"/></animateMotion></g>`;
    s += `<g class="vfx-swing" style="transform-origin:420px 266px"><line x1="384" y1="266" x2="420" y2="300" stroke="#e8cf7a" stroke-width="2"/><g transform="rotate(14 420 300)"><path d="M412 290h80l18 26-18 26h-80z" fill="#fff8e6"/><circle cx="424" cy="316" r="5" fill="#d6c08a"/><text x="464" y="328" font-size="34" font-weight="900" fill="#a80d22" text-anchor="middle" font-family="Inter,Arial">5%</text></g></g>`;
    for (let i = 0; i < 22; i++) { const x = 40 + (i * 89) % 440, y = 40 + (i * 53) % 150, c = ["#ff5262", "#ffd25e", "#c8f000", "#7fd4ff", "#fff"][i % 5]; s += `<rect class="vfx-conf" style="animation-delay:${(i * .23 % 3).toFixed(2)}s" x="${x}" y="${y}" width="${6 + i % 4}" height="${3 + i % 3}" rx="1" fill="${c}" transform="rotate(${(i * 37) % 180} ${x} ${y})"/>`; }
    return svg(s);
  }
  function artWallet() {
    let s = `<circle cx="260" cy="220" r="210" fill="url(#vfxglow)"/>` + ground(260, 402, 220, 24);
    s += `<g class="vfx-float"><rect x="170" y="128" width="190" height="120" rx="16" fill="url(#vfxgold)" transform="rotate(-12 265 188)"/><text x="196" y="186" font-size="14" font-weight="800" fill="#4a3300" transform="rotate(-12 265 188)" font-family="Inter,Arial">VerifyFlow</text>`;
    s += `<rect x="110" y="170" width="300" height="200" rx="34" fill="#173a26"/><rect x="110" y="170" width="300" height="200" rx="34" fill="url(#vfxshade)" opacity=".5"/><rect x="110" y="198" width="300" height="10" fill="#0f2a1b"/>`;
    s += `<rect x="330" y="236" width="96" height="66" rx="20" fill="#0f2a1b"/><circle cx="364" cy="269" r="13" fill="url(#vfxgold)"/>`;
    s += `<rect x="248" y="170" width="24" height="200" fill="url(#vfxred)"/><path d="M260 176C220 132 196 168 226 186C238 192 252 186 260 176Z" fill="#e0283f" stroke="#8d0b1d" stroke-width="2"/><path d="M260 176C300 132 324 168 294 186C282 192 268 186 260 176Z" fill="#e0283f" stroke="#8d0b1d" stroke-width="2"/><circle cx="260" cy="180" r="11" fill="#ff5262" stroke="#8d0b1d" stroke-width="2"/></g>`;
    [[96, 120, 24, "₦"], [430, 120, 20, "₦"], [460, 210, 16, "$"], [70, 240, 17, "₿"]].forEach(([x, y, r, t], i) => {
      s += `<g class="vfx-bob" style="animation-delay:${i * .55}s"><circle cx="${x}" cy="${y}" r="${r}" fill="url(#vfxgold)" stroke="#c48a18" stroke-width="2"/><text x="${x}" y="${y + r * .4}" font-size="${r * 1.1}" font-weight="900" fill="#7a4b00" text-anchor="middle" font-family="Inter,Arial">${t}</text></g>`;
    });
    const chips = [[24, 310, "Card"], [96, 352, "Bank transfer"], [330, 346, "USSD"], [404, 300, "Crypto"]];
    chips.forEach(([x, y, t], i) => { const w = 22 + t.length * 7.6; s += `<g class="vfx-bob" style="animation-delay:${.3 + i * .45}s"><rect x="${x}" y="${y}" width="${w}" height="32" rx="16" fill="#151b19" stroke="#c8f00066" stroke-width="1.5"/><text x="${x + w / 2}" y="${y + 21}" font-size="12.5" font-weight="700" fill="#eef2f0" text-anchor="middle" font-family="Inter,Arial">${t}</text></g>`; });
    s += spark(470, 60, 10, .3) + spark(50, 60, 8, 1.2);
    return svg(s);
  }
  function artDeals() {
    let s = `<circle cx="260" cy="220" r="210" fill="url(#vfxglow)"/>` + ground(260, 402, 220, 24);
    const ticket = (x, y, w, h, rot, fill, ink, title, sub, d) => `<g class="vfx-bob" style="animation-delay:${d}s"><g transform="rotate(${rot} ${x + w / 2} ${y + h / 2})">` +
      `<path d="M${x + 14} ${y}h${w - 28}a14 14 0 0 0 14 14v${h / 2 - 26}a12 12 0 0 0 0 24v${h / 2 - 26}a14 14 0 0 0 -14 14h${-(w - 28)}a14 14 0 0 0 -14 -14v${-(h / 2 - 26)}a12 12 0 0 0 0 -24v${-(h / 2 - 26)}a14 14 0 0 0 14 -14z" fill="${fill}"/>` +
      `<line x1="${x + w - 70}" y1="${y + 12}" x2="${x + w - 70}" y2="${y + h - 12}" stroke="${ink}" stroke-opacity=".35" stroke-width="2" stroke-dasharray="5 6"/>` +
      `<text x="${x + 26}" y="${y + h / 2 - 2}" font-size="30" font-weight="900" fill="${ink}" font-family="Inter,Arial">${title}</text><text x="${x + 27}" y="${y + h / 2 + 24}" font-size="13" font-weight="700" fill="${ink}" opacity=".8" font-family="Inter,Arial">${sub}</text>` +
      `<path d="${star5(x + w - 35, y + h / 2, 15, 6.5)}" fill="${ink}" opacity=".85"/></g></g>`;
    s += ticket(96, 96, 330, 112, -8, "url(#vfxgold)", "#5a3200", "5% CASH", "on every friend’s product order", 0);
    s += ticket(80, 210, 330, 112, 5, "url(#vfxred)", "#fff4e0", "REFUNDED", "if your OTP code never arrives", .5);
    s += ticket(120, 300, 300, 96, -3, "#c8f000", "#1c2400", "₦ TOP-UPS", "card · transfer · USSD · crypto", 1);
    s += spark(456, 80, 12, .2) + spark(60, 120, 9, 1) + spark(470, 300, 8, 1.6);
    return svg(s);
  }
  const sleighSvg = () => {
    let r = "";
    [0, 46, 92].forEach((x, i) => {
      r += `<g transform="translate(${x} ${i % 2 ? -3 : 0})"><ellipse cx="16" cy="20" rx="14" ry="6.5"/><path d="M27 17l7-9 4 1-5 10z"/><ellipse cx="37" cy="8" rx="5.5" ry="3.6"/><path d="M36 4l-2-7m2 7l3-6m-5-1l-3-2m6 0l3-3" stroke-width="1.6" fill="none" stroke="currentColor" stroke-linecap="round"/>` +
        `<path d="M8 24l-7 7M12 25l-3 9M22 25l7 7M25 24l9 4" stroke-width="2.2" fill="none" stroke="currentColor" stroke-linecap="round"/>${i === 2 ? '<circle cx="42" cy="8.5" r="2.4" fill="#ff4d5e"/>' : ""}</g>`;
    });
    r += `<path d="M-2 20C-40 26 -70 26 -96 22" stroke-width="1.4" fill="none" stroke="currentColor" opacity=".7"/>`;
    r += `<g transform="translate(-150 0)"><path d="M2 30h62c8 0 12-6 10-14l-6 2c0 5-2 6-6 6H8c-6 0-8-6-4-10z"/><path d="M14 12h40l-4 14H18z"/><circle cx="34" cy="0" r="6"/><path d="M26 12c0-10 16-10 16 0z"/><path d="M29-4l9-8 4 2-7 8z" fill="#ff4d5e"/><circle cx="43" cy="-11" r="2.6" fill="#fff"/><rect x="40" y="4" width="14" height="10" rx="2" fill="#ff4d5e"/></g>`;
    return `<svg viewBox="-160 -20 300 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false"><g fill="currentColor">${r}</g></svg>`;
  };

  /* ================================================================ */
  /* Ribbon with countdown                                            */
  /* ================================================================ */
  function ribbon() {
    if (store.sget("vf_xmas_ribbon_off") === "1") return;
    const r = el("div", "vfx-ribbon");
    r.setAttribute("role", "note");
    r.innerHTML = `<span class="vfx-r-tree" aria-hidden="true">🎄</span><span class="vfx-r-text"></span><a class="vfx-r-link" href="${isHome() ? "#vfx-picks" : "/#vfx-picks"}">Christmas picks <span aria-hidden="true">→</span></a><button type="button" class="vfx-r-close" aria-label="Hide Christmas greeting">×</button>`;
    const anchor = doc.querySelector(".vf-announce, .announcement");
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(r, anchor.nextSibling);
    else doc.body.insertBefore(r, doc.body.firstChild);
    const text = r.querySelector(".vfx-r-text");
    const unit = (n, u) => `<i>${pad(n)}<small>${u}</small></i>`;
    const count = (to, label) => { const s = Math.max(0, Math.floor((to - Date.now()) / 1000)); return `<span class="vfx-r-count"><span class="vfx-r-lbl">${label}</span>${unit(Math.floor(s / 86400), "d")}${unit(Math.floor(s % 86400 / 3600), "h")}${unit(Math.floor(s % 3600 / 60), "m")}${unit(s % 60, "s")}</span>`; };
    function tick() {
      const now = Date.now();
      if (now < XMAS) text.innerHTML = `<b>Merry Christmas from VerifyFlow</b>${count(XMAS, "Christmas in")}`;
      else if (now < BOXING) text.innerHTML = `<b>Merry Christmas! 🎅</b><span class="vfx-r-msg">Wishing you joy, peace and good news today.</span>`;
      else if (now < NEW_YEAR) text.innerHTML = `<b>Happy holidays from VerifyFlow</b>${count(NEW_YEAR, (YEAR + 1) + " in")}`;
      else text.innerHTML = `<b>Happy New Year ${YEAR + 1}!</b>`;
    }
    tick();
    const t = setInterval(tick, 1000);
    r.querySelector(".vfx-r-close").addEventListener("click", () => { clearInterval(t); store.sset("vf_xmas_ribbon_off", "1"); r.remove(); });
  }

  /* ================================================================ */
  /* String lights under the header + Santa hat on the logo           */
  /* ================================================================ */
  function lights() {
    const h = header();
    if (!h) return;
    if (getComputedStyle(h).position === "static") h.style.position = "relative";
    const wrap = el("div", "vfx-lights");
    wrap.setAttribute("aria-hidden", "true");
    h.appendChild(wrap);
    const cols = ["#ff4d5e", "#ffd25e", "#c8f000", "#7fd4ff", "#ff9a3c", "#ffffff"];
    function draw() {
      const w = Math.max(320, h.getBoundingClientRect().width), gap = w < 700 ? 38 : 48, n = Math.ceil(w / gap) + 1;
      let path = "", bulbs = "";
      for (let i = 0; i < n; i++) {
        const x0 = i * gap, x1 = x0 + gap;
        path += (i ? "" : `M${x0} 2`) + `Q${x0 + gap / 2} 16 ${x1} 2`;
        const bx = x0 + gap / 2, by = 9, c = cols[i % cols.length];
        bulbs += `<g class="vfx-lb" style="--c:${c};animation-delay:${((i * 0.41) % 2.2).toFixed(2)}s"><rect x="${bx - 2.6}" y="${by}" width="5.2" height="4" rx="1" fill="#2c3330"/><path d="M${bx} ${by + 3}c-5 3-5.5 9-3.4 12.5 1 1.6 5.8 1.6 6.8 0 2.1-3.5 1.6-9.5-3.4-12.5z" fill="${c}"/><ellipse cx="${bx - 1.2}" cy="${by + 8}" rx="1" ry="2.2" fill="#fff" opacity=".7"/></g>`;
      }
      wrap.innerHTML = `<svg width="${w}" height="30" viewBox="0 0 ${w} 30" xmlns="http://www.w3.org/2000/svg"><path d="${path}" fill="none" stroke="#1d2a22" stroke-width="2"/>${bulbs}</svg>`;
    }
    draw();
    let rt; window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(draw, 150); }, { passive: true });
  }
  function santaHat() {
    const h = header();
    const brand = (h && (h.querySelector("a.brand, .vf-store-brand, a[href='/']"))) || doc.querySelector("a.brand");
    if (!brand) return;
    if (getComputedStyle(brand).position === "static") brand.style.position = "relative";
    const hat = el("button", "vfx-hat");
    hat.type = "button";
    hat.setAttribute("aria-label", "Ring the Christmas bells");
    hat.innerHTML = `<svg viewBox="0 0 64 52" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M8 38C10 18 26 4 44 8c8 2 12 10 14 20l-6 2c-2-6-5-10-9-11 2 6 2 12 0 19z" fill="#d7192f"/><path d="M14 30c6-12 18-18 28-16" stroke="#fff" stroke-opacity=".25" stroke-width="3" fill="none" stroke-linecap="round"/><rect x="2" y="34" width="50" height="13" rx="6.5" fill="#fff"/><circle cx="57" cy="31" r="6.5" fill="#fff"/></svg>`;
    if (brand.querySelector('img[src*="verifyflow-logo"]')) hat.classList.add("on-mark");
    brand.appendChild(hat);
    hat.addEventListener("click", e => { e.preventDefault(); e.stopPropagation(); hat.classList.remove("is-ring"); void hat.offsetWidth; hat.classList.add("is-ring"); jingle(); burst(e.clientX, e.clientY); });
  }

  /* ================================================================ */
  /* Snow                                                             */
  /* ================================================================ */
  function snow() {
    const c = el("canvas", "vfx-snow");
    c.setAttribute("aria-hidden", "true");
    doc.body.appendChild(c);
    const ctx = c.getContext("2d");
    if (!ctx) return;
    let W = 0, H = 0, dpr = Math.min(2, window.devicePixelRatio || 1), flakes = [], raf = 0, t = 0;
    const mk = any => { const z = Math.random(); return { x: Math.random() * W, y: any ? Math.random() * H : -12, z, r: .7 + z * 2.6, v: .25 + z * 1.05, ph: Math.random() * 6.28, crystal: z > .82 && Math.random() < .55, rot: Math.random() * 6.28, lime: Math.random() < .12 }; };
    function size() { W = innerWidth; H = innerHeight; c.width = W * dpr; c.height = H * dpr; c.style.width = W + "px"; c.style.height = H + "px"; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); const n = Math.round(Math.min(120, W / 12)); flakes = []; for (let i = 0; i < n; i++) flakes.push(mk(true)); }
    function crystal(f) {
      ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.strokeStyle = f.lime ? "rgba(214,250,60,.85)" : "rgba(255,255,255,.9)"; ctx.lineWidth = 1.1; ctx.beginPath();
      const R = f.r * 2.6;
      for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3, ca = Math.cos(a), sa = Math.sin(a); ctx.moveTo(0, 0); ctx.lineTo(ca * R, sa * R); const bx = ca * R * .55, by = sa * R * .55, b1 = a + .6, b2 = a - .6; ctx.moveTo(bx, by); ctx.lineTo(bx + Math.cos(b1) * R * .3, by + Math.sin(b1) * R * .3); ctx.moveTo(bx, by); ctx.lineTo(bx + Math.cos(b2) * R * .3, by + Math.sin(b2) * R * .3); }
      ctx.stroke(); ctx.restore();
    }
    function frame() {
      raf = requestAnimationFrame(frame);
      if (doc.visibilityState !== "visible") return;
      t += 1;
      const fade = Math.max(.4, 1 - scrollY / 1400);
      c.style.opacity = String(fade);
      ctx.clearRect(0, 0, W, H);
      const wind = Math.sin(t / 420) * .55 + Math.sin(t / 97) * .15;
      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        f.y += f.v; f.ph += .012 + f.z * .01; f.x += Math.sin(f.ph) * (.25 + f.z * .35) + wind * (.4 + f.z); f.rot += .004;
        if (f.y > H + 12 || f.x < -30 || f.x > W + 30) { flakes[i] = mk(false); if (f.x < -30) flakes[i].x = W + 10; continue; }
        if (f.crystal) crystal(f);
        else { ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.283); ctx.fillStyle = f.lime ? "rgba(214,250,60,.75)" : `rgba(255,255,255,${(.45 + f.z * .5).toFixed(2)})`; ctx.fill(); }
      }
    }
    const start = () => { if (raf) return; size(); c.hidden = false; raf = requestAnimationFrame(frame); };
    const stop = () => { cancelAnimationFrame(raf); raf = 0; ctx.clearRect(0, 0, W, H); c.hidden = true; };
    window.addEventListener("resize", () => { if (raf) size(); }, { passive: true });
    if (fxOn) start(); else c.hidden = true;
    onFx(on => (on ? start() : stop()));
  }

  /* ================================================================ */
  /* Festive controls (snow on/off) + Christmas card                  */
  /* ================================================================ */
  function controls() {
    const dock = el("div", "vfx-dock");
    const fx = el("button", "vfx-fxbtn");
    fx.type = "button";
    const label = () => { fx.innerHTML = `<span aria-hidden="true">❄</span>${fxOn ? "Snow on" : "Snow off"}`; fx.setAttribute("aria-pressed", fxOn ? "true" : "false"); };
    label();
    fx.addEventListener("click", () => { setFx(!fxOn); label(); });
    dock.appendChild(fx);
    if (isHome() && store.get("vf_xmas_card_" + YEAR) !== "opened") {
      const env = el("button", "vfx-envelope");
      env.type = "button";
      env.innerHTML = `<span class="vfx-env-ico" aria-hidden="true"><svg viewBox="0 0 40 30"><rect x="1" y="3" width="38" height="26" rx="4" fill="#fff8e6"/><path d="M2 5l18 13L38 5" fill="none" stroke="#c8102e" stroke-width="2.5"/><circle cx="20" cy="18" r="5" fill="#c8102e"/><path d="M18 18l1.5 1.5 3-3" stroke="#fff" stroke-width="1.6" fill="none"/></svg></span><span>A Christmas card for you</span>`;
      env.addEventListener("click", () => { openCard(); env.remove(); });
      dock.appendChild(env);
      setTimeout(() => env.classList.add("is-in"), 4500);
    }
    doc.body.appendChild(dock);
  }
  function openCard() {
    store.set("vf_xmas_card_" + YEAR, "opened");
    const ov = el("div", "vfx-modal");
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-modal", "true");
    ov.setAttribute("aria-label", "A Christmas card from VerifyFlow");
    ov.innerHTML = `<div class="vfx-card"><button type="button" class="vfx-card-x" aria-label="Close">×</button>
      <div class="vfx-card-left">${artTree()}</div>
      <div class="vfx-card-right"><span class="vfx-kick">MERRY CHRISTMAS</span><h3>From all of us at <em>VerifyFlow</em></h3>
      <p>Thank you for trusting us with your numbers, your growth and your business this year. May your Christmas be full of joy, peace and good news — and may ${YEAR + 1} be your best year yet.</p>
      <p class="vfx-sign">— The VerifyFlow team 🎄</p>
      <div class="vfx-ctas"><a class="vfx-btn" href="#vfx-picks" data-close>See Christmas picks</a><button type="button" class="vfx-btn ghost" data-close>Close</button></div></div>
      <div class="vfx-card-cover" aria-hidden="true"><div class="vfx-cover-face"><svg viewBox="0 0 200 200" class="vfx-wreath"><circle cx="100" cy="100" r="62" fill="none" stroke="#1f8a4c" stroke-width="26"/><circle cx="100" cy="100" r="62" fill="none" stroke="#3fae62" stroke-width="10" stroke-dasharray="4 7"/>${[0, 40, 80, 120, 160, 200, 240, 280, 320].map(a => `<circle cx="${(100 + Math.cos(a * Math.PI / 180) * 62).toFixed(1)}" cy="${(100 + Math.sin(a * Math.PI / 180) * 62).toFixed(1)}" r="6" fill="${a % 80 ? "#ffd25e" : "#ff4d5e"}"/>`).join("")}<path d="M100 150l-22 30 18-4 4 16 4-16 18 4z" fill="#c8102e"/><path d="M100 156C70 130 60 160 84 166c8 2 12-4 16-10zM100 156c30-26 40 4 16 10-8 2-12-4-16-10z" fill="#e0283f"/><circle cx="100" cy="157" r="7" fill="#ff5262"/></svg><b>Merry Christmas</b><small>from VerifyFlow</small></div></div></div>`;
    doc.body.appendChild(ov);
    const close = () => { ov.classList.remove("is-open"); setTimeout(() => ov.remove(), 400); doc.removeEventListener("keydown", key); };
    const key = e => { if (e.key === "Escape") close(); };
    doc.addEventListener("keydown", key);
    ov.addEventListener("click", e => { if (e.target === ov || e.target.closest("[data-close], .vfx-card-x")) close(); });
    requestAnimationFrame(() => { ov.classList.add("is-open"); setTimeout(() => ov.classList.add("is-flipped"), 650); });
    setTimeout(() => ov.querySelector(".vfx-card-x").focus(), 50);
    jingle();
    const r = ov.querySelector(".vfx-card").getBoundingClientRect();
    setTimeout(() => burst(r.left + r.width / 2, r.top + r.height / 2, 60), 700);
  }

  /* ================================================================ */
  /* Sparkle burst + jingle bells (only ever after a click)           */
  /* ================================================================ */
  function burst(x, y, n = 28) {
    if (reduce) return;
    const cols = ["#ff4d5e", "#ffd25e", "#c8f000", "#ffffff", "#7fd4ff"];
    for (let i = 0; i < n; i++) {
      const p = el("i", "vfx-pt");
      const a = Math.random() * Math.PI * 2, d = 60 + Math.random() * 140;
      p.style.cssText = `left:${x}px;top:${y}px;--dx:${Math.cos(a) * d}px;--dy:${Math.sin(a) * d - 40}px;--c:${cols[i % cols.length]};--r:${Math.random() * 360}deg`;
      doc.body.appendChild(p);
      setTimeout(() => p.remove(), 1300);
    }
  }
  let actx = null;
  function jingle() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      actx = actx || new AC();
      if (actx.state === "suspended") actx.resume();
      const now = actx.currentTime + .05, master = actx.createGain();
      master.gain.value = .16; master.connect(actx.destination);
      // "Jingle Bells" (James Lord Pierpont, 1857 — public domain), first phrase.
      const E = 659.25, G = 783.99, C = 523.25, D = 587.33;
      const notes = [[E, 0, .22], [E, .25, .22], [E, .5, .45], [E, 1, .22], [E, 1.25, .22], [E, 1.5, .45], [E, 2, .22], [G, 2.25, .22], [C, 2.5, .3], [D, 2.85, .12], [E, 3, .8]];
      notes.forEach(([f, at, len]) => {
        [[1, .6], [2.76, .18], [5.4, .07]].forEach(([m, g]) => {
          const o = actx.createOscillator(), v = actx.createGain();
          o.type = "sine"; o.frequency.value = f * m;
          v.gain.setValueAtTime(0, now + at); v.gain.linearRampToValueAtTime(g, now + at + .008); v.gain.exponentialRampToValueAtTime(.0005, now + at + len + .5 / m);
          o.connect(v); v.connect(master); o.start(now + at); o.stop(now + at + len + 1);
        });
      });
      // sleigh bells shaker on the beat
      const buf = actx.createBuffer(1, actx.sampleRate * .12, actx.sampleRate), ch = buf.getChannelData(0);
      for (let i = 0; i < ch.length; i++) ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (actx.sampleRate * .03));
      for (let b = 0; b < 8; b++) {
        const s = actx.createBufferSource(), hp = actx.createBiquadFilter(), v = actx.createGain();
        s.buffer = buf; hp.type = "highpass"; hp.frequency.value = 6000; v.gain.value = .35;
        s.connect(hp); hp.connect(v); v.connect(master); s.start(now + b * .5);
      }
    } catch (e) {}
  }

  /* ================================================================ */
  /* Home: Christmas slideshow                                        */
  /* ================================================================ */
  const D = "/dashboard";
  const cat = c => D + "?category=" + c + "#catalogue";
  const SLIDES = [
    { kick: "MERRY CHRISTMAS FROM VERIFYFLOW", h: "Christmas is here.", em: "Everything you need is one wallet away.", p: "OTP numbers, rentals, proxies and social boosters are delivered automatically — even while you celebrate. Domains, websites and email are a few taps away.", ctas: [["See Christmas picks", "#vfx-picks"], ["Fund your wallet", "/account?panel=wallet#panel-wallet"]], art: artTree },
    { kick: "CHRISTMAS DEALS & PERKS", h: "More value", em: "every time you order.", p: "Earn 5% cash on your friends’ orders, get refunded if an OTP code never arrives, and top up in Naira with Flutterwave or bank transfer, or with crypto.", ctas: [["See the perks", "#vfx-deals"], ["Get my referral link", "/referrals"]], art: artDeals },
    { kick: "NEW PHONE FOR CHRISTMAS?", h: "Set up every app", em: "in seconds.", p: "Get a number for WhatsApp, Telegram, Google, TikTok and more. The code shows up in your account — and if no code arrives, you’re refunded to your wallet.", ctas: [["Get an OTP number", cat("sms")], ["How it works", "/otp-verification"]], art: artPhone },
    { kick: "TRAVELLING THIS DECEMBER?", h: "Keep a number", em: "for the whole holiday.", p: "Rent a number that keeps receiving SMS for days or weeks, or get a private monthly number of your own.", ctas: [["See number rentals", cat("rentals")], ["Dedicated numbers", cat("dedicated")]], art: artGlobe },
    { kick: "FESTIVE SEASON IS SELLING SEASON", h: "Put your business online", em: "before the New Year.", p: "Build a website with AI, register your domain and set up business email — all paid from your VerifyFlow wallet.", ctas: [["Build my website", "/website-builder"], ["Find a domain", "/domains"]], art: artShop },
    { kick: "SHINE THIS SEASON", h: "Make your page", em: "sparkle this Christmas.", p: "Followers, views and likes for Instagram, TikTok, YouTube and more — ordered and delivered automatically.", ctas: [["See social boosters", cat("marketing")]], art: artSocial },
    { kick: "SHARE THE JOY", h: "Bring your friends.", em: "Earn 5% cash.", p: "Earn 5% of every product order placed by friends who join with your link, paid to your bank account or USDT wallet.", ctas: [["Get my referral link", "/referrals"], ["How it works", "/referrals#how"]], art: artShare },
    { kick: "ONE WALLET FOR THE HOLIDAYS", h: "Top up once.", em: "Shop all season.", p: "Pay in Naira with Flutterwave or a direct bank transfer — or top up with crypto. Your balance is ready straight away.", ctas: [["Fund my wallet", "/account?panel=wallet#panel-wallet"]], art: artWallet }
  ];
  function carousel() {
    const anchor = doc.querySelector(".vf-service-slideshow");
    if (!anchor) return;
    const root = el("section", "vfx-hero");
    root.setAttribute("aria-roledescription", "carousel");
    root.setAttribute("aria-label", "Christmas on VerifyFlow");
    let stars = "";
    for (let i = 0; i < 40; i++) stars += `<i style="left:${(i * 37.3) % 100}%;top:${(i * 23.7) % 62}%;animation-delay:${(i * .29) % 3}s;--s:${1 + (i % 3)}px"></i>`;
    root.innerHTML = `<div class="vfx-sky" aria-hidden="true">${stars}<span class="vfx-moon"></span><span class="vfx-aurora"></span></div>
      <div class="vfx-track">${SLIDES.map((s, i) => `<article class="vfx-slide${i ? "" : " is-active"}" role="group" aria-roledescription="slide" aria-label="${i + 1} of ${SLIDES.length}"${i ? ' aria-hidden="true"' : ""}>
        <div class="vfx-copy"><span class="vfx-kick">${s.kick}</span><h2>${s.h} <em>${s.em}</em></h2><p>${s.p}</p>
        <div class="vfx-ctas">${s.ctas.map((c, j) => `<a class="vfx-btn${j ? " ghost" : ""}" href="${c[1]}"${i ? ' tabindex="-1"' : ""} data-track="Christmas slide ${i + 1}: ${c[0]}">${c[0]}${j ? "" : ' <span aria-hidden="true">→</span>'}</a>`).join("")}</div></div>
        <div class="vfx-art">${s.art()}</div></article>`).join("")}</div>
      <div class="vfx-hills" aria-hidden="true"><svg viewBox="0 0 1440 120" preserveAspectRatio="none"><path d="M0 70C180 30 330 92 520 64S860 20 1040 58 1300 40 1440 60V120H0Z" fill="#e8f0f6" opacity=".18"/><path d="M0 92C220 64 420 110 640 88S1020 60 1220 86 1380 80 1440 84V120H0Z" fill="#f4f8fb"/></svg></div>
      <button type="button" class="vfx-arrow prev" aria-label="Previous slide">‹</button><button type="button" class="vfx-arrow next" aria-label="Next slide">›</button>
      <div class="vfx-dots" role="tablist" aria-label="Choose a Christmas slide">${SLIDES.map((s, i) => `<button type="button" role="tab" aria-label="Slide ${i + 1}: ${s.kick.toLowerCase()}" aria-selected="${i ? "false" : "true"}"${i ? "" : ' class="is-on"'}><span></span></button>`).join("")}</div>
      <button type="button" class="vfx-pause" aria-label="Pause slideshow"><span aria-hidden="true">❚❚</span></button>`;
    anchor.parentNode.insertBefore(root, anchor);

    const slides = [...root.querySelectorAll(".vfx-slide")], dots = [...root.querySelectorAll(".vfx-dots button")];
    const DUR = 7000;
    let index = 0, timer = 0, startAt = 0, paused = reduce, hover = false, raf = 0;
    const pauseBtn = root.querySelector(".vfx-pause");
    function go(n, user) {
      n = (n + slides.length) % slides.length;
      if (n === index) return;
      const old = slides[index];
      old.classList.remove("is-active"); old.classList.add("is-leaving"); old.setAttribute("aria-hidden", "true");
      old.querySelectorAll("a").forEach(a => a.setAttribute("tabindex", "-1"));
      setTimeout(() => old.classList.remove("is-leaving"), 900);
      index = n;
      const cur = slides[index];
      cur.classList.add("is-active"); cur.removeAttribute("aria-hidden");
      cur.querySelectorAll("a").forEach(a => a.removeAttribute("tabindex"));
      dots.forEach((d, i) => { d.classList.toggle("is-on", i === index); d.setAttribute("aria-selected", i === index ? "true" : "false"); });
      startAt = performance.now();
      if (user && !reduce) { /* keep playing after a manual change */ }
    }
    function loop(now) {
      raf = requestAnimationFrame(loop);
      const active = !paused && !hover && doc.visibilityState === "visible";
      if (!active) { startAt = now - (root._elapsed || 0); return; }
      const el2 = now - startAt; root._elapsed = el2;
      dots[index].style.setProperty("--p", Math.min(1, el2 / DUR));
      if (el2 >= DUR) { root._elapsed = 0; dots[index].style.setProperty("--p", 0); go(index + 1); }
    }
    startAt = performance.now();
    raf = requestAnimationFrame(loop);
    const setPaused = p => { paused = p; pauseBtn.innerHTML = p ? '<span aria-hidden="true">▶</span>' : '<span aria-hidden="true">❚❚</span>'; pauseBtn.setAttribute("aria-label", p ? "Play slideshow" : "Pause slideshow"); root.classList.toggle("is-paused", p); };
    setPaused(paused);
    pauseBtn.addEventListener("click", () => setPaused(!paused));
    root.querySelector(".prev").addEventListener("click", () => { dots[index].style.setProperty("--p", 0); root._elapsed = 0; go(index - 1, true); });
    root.querySelector(".next").addEventListener("click", () => { dots[index].style.setProperty("--p", 0); root._elapsed = 0; go(index + 1, true); });
    dots.forEach((d, i) => d.addEventListener("click", () => { dots[index].style.setProperty("--p", 0); root._elapsed = 0; go(i, true); }));
    root.addEventListener("mouseenter", () => { hover = true; });
    root.addEventListener("mouseleave", () => { hover = false; });
    root.addEventListener("focusin", () => { hover = true; });
    root.addEventListener("focusout", () => { hover = false; });
    root.addEventListener("keydown", e => { if (e.key === "ArrowLeft") { go(index - 1, true); } if (e.key === "ArrowRight") { go(index + 1, true); } });
    let sx = null, sy = 0;
    root.addEventListener("pointerdown", e => { if (e.pointerType === "mouse") return; sx = e.clientX; sy = e.clientY; }, { passive: true });
    root.addEventListener("pointerup", e => { if (sx == null) return; const dx = e.clientX - sx, dy = e.clientY - sy; sx = null; if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) { root._elapsed = 0; dots[index].style.setProperty("--p", 0); go(index + (dx < 0 ? 1 : -1), true); } }, { passive: true });
    // gentle parallax on the artwork
    if (!reduce) root.addEventListener("pointermove", e => { const r = root.getBoundingClientRect(); root.style.setProperty("--mx", ((e.clientX - r.left) / r.width - .5).toFixed(3)); root.style.setProperty("--my", ((e.clientY - r.top) / r.height - .5).toFixed(3)); }, { passive: true });
    root.querySelectorAll('a[href="#vfx-deals"]').forEach(a => a.addEventListener("click", e => { const t = doc.getElementById("vfx-deals"); if (t) { e.preventDefault(); t.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" }); } }));
    root.querySelectorAll('a[href="#vfx-picks"]').forEach(a => a.addEventListener("click", e => { const t = doc.getElementById("vfx-picks"); if (t) { e.preventDefault(); t.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" }); } }));
  }

  /* ================================================================ */
  /* Home: Christmas deals & perks (real perks only, no price claims) */
  /* ================================================================ */
  function deals() {
    const after = doc.getElementById("vf-concierge") || doc.querySelector(".vf-service-slideshow");
    if (!after) return;
    const sec = el("section", "vfx-deals");
    sec.id = "vfx-deals";
    sec.setAttribute("aria-labelledby", "vfx-deals-title");
    const cards = [
      ["gold", "5%", "CASH BACK FOR SHARING", "Earn 5% of every product order placed by friends who join with your link.", "Get my link", "/referrals"],
      ["red", "↺", "REFUNDED IF NO CODE ARRIVES", "OTP orders that never receive a code are refunded to your wallet.", "Get an OTP number", cat("sms")],
      ["lime", '<span data-vfx-domain>.com</span>', "DOMAINS AT LIVE PRICES", "Search and register your name — priced live from the registrar.", "Find a domain", "/domains"],
      ["gold", "₦", "TOP UP YOUR WAY", "Card, bank transfer or USSD with Flutterwave — or top up with crypto.", "Fund my wallet", "/account?panel=wallet#panel-wallet"]
    ];
    sec.innerHTML = `<div class="vfx-deals-head"><span class="vfx-kick">🎁 GOOD VALUE THIS CHRISTMAS</span><h2 id="vfx-deals-title">Christmas deals <em>&amp; perks</em></h2></div>
      <div class="vfx-deals-row">${cards.map(([tone, big, label, text, cta, href], i) => `<a class="vfx-ticket vfx-tone-${tone}" href="${href}" style="--i:${i}" data-track="Christmas perk: ${label}">
        <span class="vfx-ticket-big">${big}</span><span class="vfx-ticket-body"><b>${label}</b><small>${text}</small><span class="vfx-ticket-cta">${cta} <span aria-hidden="true">→</span></span></span></a>`).join("")}</div>`;
    after.parentNode.insertBefore(sec, after.nextSibling);
    // Show the live "from" price for domains once the section is near the screen.
    const fill = () => fetch("/api/domains/catalog", { headers: { Accept: "application/json" } }).then(r => r.json()).then(d => {
      const prices = (d && d.items || []).filter(i => i.registrationSupported && Number(i.retailRegistrationUsd) > 0).map(i => Number(i.retailRegistrationUsd));
      if (!prices.length) return;
      const from = Math.min(...prices);
      const slot = sec.querySelector("[data-vfx-domain]");
      if (slot) { slot.innerHTML = `<small>from</small>$${from.toFixed(2)}`; slot.parentNode.classList.add("is-price"); }
    }).catch(() => {});
    if ("IntersectionObserver" in window) { const io = new IntersectionObserver(e => { if (e.some(x => x.isIntersecting)) { io.disconnect(); fill(); } }, { rootMargin: "300px" }); io.observe(sec); } else fill();
  }

  /* ================================================================ */
  /* Home: Christmas picks                                            */
  /* ================================================================ */
  const PICKS = [
    ["📱", "For the new phone", "Codes for WhatsApp, Telegram, Google, TikTok and more.", "Get an OTP number", cat("sms"), "red"],
    ["✈️", "For the traveller", "A number that keeps receiving SMS for days or weeks.", "See rentals", cat("rentals"), "gold"],
    ["🏪", "For the business owner", "A website, your own domain and business email.", "Start building", "/website-builder", "lime"],
    ["🌟", "For the creator", "Followers, views and likes for your festive posts.", "See boosters", cat("marketing"), "red"],
    ["🛡️", "For the builder", "Mobile proxies, cloud servers and RDP.", "See servers", cat("rdp"), "gold"],
    ["🎁", "For your friends", "Share your link and earn 5% of their product orders.", "Get my link", "/referrals", "lime"]
  ];
  function picks() {
    const after = doc.getElementById("vf-concierge") || doc.querySelector(".vf-service-slideshow");
    if (!after) return;
    const sec = el("section", "vfx-picks");
    sec.id = "vfx-picks";
    sec.setAttribute("aria-labelledby", "vfx-picks-title");
    sec.innerHTML = `<div class="vfx-picks-head"><span class="vfx-kick">🎄 THE VERIFYFLOW CHRISTMAS SHOP</span><h2 id="vfx-picks-title">Christmas picks for <em>everyone on your list</em></h2><p>Top up once and pay for all of it from one VerifyFlow wallet.</p></div>
      <div class="vfx-picks-grid">${PICKS.map(([ic, t, d, cta, href, tone], i) => `<a class="vfx-pick vfx-tone-${tone}" href="${href}" style="--i:${i}" data-track="Christmas pick: ${t}">
        <span class="vfx-pick-ribbon" aria-hidden="true"></span><span class="vfx-pick-bow" aria-hidden="true"></span>
        <span class="vfx-pick-ico" aria-hidden="true">${ic}</span><b>${t}</b><small>${d}</small><span class="vfx-pick-cta">${cta} <span aria-hidden="true">→</span></span></a>`).join("")}</div>`;
    after.parentNode.insertBefore(sec, after.nextSibling);
    if ("IntersectionObserver" in window && !reduce) {
      sec.classList.add("is-wait");
      const io = new IntersectionObserver(en => { if (en.some(x => x.isIntersecting)) { sec.classList.remove("is-wait"); sec.classList.add("is-in"); io.disconnect(); } }, { threshold: .15 });
      io.observe(sec);
    }
  }

  /* ================================================================ */
  /* Snowy village above the footer (every page)                      */
  /* ================================================================ */
  function village() {
    const foot = doc.querySelector("footer.vf-mega-footer, body > footer, footer");
    if (!foot || !foot.parentNode) return;
    const v = el("section", "vfx-village");
    v.setAttribute("aria-label", "Season's greetings");
    let houses = "", trees = "", stars = "";
    for (let i = 0; i < 46; i++) stars += `<circle class="vfx-tw" style="animation-delay:${(i * .37) % 3}s" cx="${(i * 131.7) % 1440}" cy="${8 + (i * 29.3) % 120}" r="${.8 + (i % 3) * .5}" fill="#fff"/>`;
    [[110, 1], [300, .8], [560, 1.1], [900, .9], [1130, 1.05], [1320, .85]].forEach(([x, s], i) => {
      const w = 70 * s, h = 52 * s, y = 222 - h;
      houses += `<g><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#16231c"/><path d="M${x - 8} ${y + 2}L${x + w / 2} ${y - 34 * s}L${x + w + 8} ${y + 2}Z" fill="#20322a"/><path d="M${x - 10} ${y + 3}L${x + w / 2} ${y - 36 * s}L${x + w + 10} ${y + 3}" fill="none" stroke="#f4f8fb" stroke-width="${7 * s}" stroke-linejoin="round" stroke-linecap="round"/>` +
        `<rect class="vfx-win" style="animation-delay:${i * .8}s" x="${x + w * .18}" y="${y + h * .3}" width="${w * .22}" height="${h * .28}" fill="#ffd76a"/><rect class="vfx-win" style="animation-delay:${i * .8 + .4}s" x="${x + w * .6}" y="${y + h * .3}" width="${w * .22}" height="${h * .28}" fill="#ffd76a"/><rect x="${x + w * .42}" y="${y + h * .55}" width="${w * .18}" height="${h * .45}" fill="#5a2a14"/>${i % 2 ? `<rect x="${x + w * .72}" y="${y - 28 * s}" width="${9 * s}" height="${22 * s}" fill="#16231c"/>` : ""}</g>`;
    });
    [40, 230, 250, 470, 500, 760, 800, 830, 1040, 1070, 1250, 1400].forEach((x, i) => { const s = .7 + (i % 3) * .2, y = 236; trees += `<path d="M${x} ${y - 70 * s}l${-24 * s} ${36 * s}h${10 * s}l${-18 * s} ${26 * s}h${12 * s}l${-16 * s} ${22 * s}h${72 * s}l${-16 * s} ${-22 * s}h${12 * s}l${-18 * s} ${-26 * s}h${10 * s}z" fill="${i % 2 ? "#123d24" : "#174a2c"}"/><path d="M${x} ${y - 70 * s}l${-10 * s} ${16 * s}h${20 * s}z" fill="#f4f8fb"/>`; });
    v.innerHTML = `<div class="vfx-village-copy"><span class="vfx-kick">SEASON’S GREETINGS</span><h2>Merry Christmas <em>&amp; a happy New Year</em></h2><p>From all of us at VerifyFlow — thank you for being part of ${YEAR}.</p></div>
      <svg class="vfx-village-art" viewBox="0 0 1440 260" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
        <defs><linearGradient id="vfxnight" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#06120c"/><stop offset="1" stop-color="#0d2418"/></linearGradient></defs>
        <rect width="1440" height="260" fill="url(#vfxnight)"/>${stars}<circle cx="1220" cy="56" r="26" fill="#fff6d8"/><circle cx="1232" cy="50" r="24" fill="#0a1a12"/>
        <path d="M0 200C200 150 380 196 560 176S900 140 1080 170 1320 150 1440 168V260H0Z" fill="#0f2a1c"/>${trees}${houses}
        <path d="M0 226C240 206 480 240 720 224S1200 206 1440 224V260H0Z" fill="#eef4f8"/><path d="M0 240C300 228 600 252 900 240S1300 232 1440 240V260H0Z" fill="#fff"/></svg>
      <div class="vfx-village-sleigh" aria-hidden="true">${sleighSvg()}</div>`;
    foot.parentNode.insertBefore(v, foot);
  }

  /* ================================================================ */
  /* Sleigh fly-by across the top of the home page                    */
  /* ================================================================ */
  function flyby() {
    if (reduce || !isHome()) return;
    const s = el("div", "vfx-flyby", sleighSvg());
    s.setAttribute("aria-hidden", "true");
    doc.body.appendChild(s);
    const fly = () => { if (!fxOn || doc.visibilityState !== "visible" || scrollY > 600) return; s.classList.remove("is-on"); void s.offsetWidth; s.classList.add("is-on"); };
    setTimeout(fly, 9000);
    setInterval(fly, 55000);
  }

  /* ================================================================ */
  /* Other pages: a slim Christmas note under the first hero          */
  /* ================================================================ */
  function pageNote() {
    if (isHome()) return;
    const main = doc.querySelector("main") || doc.body;
    const first = main.querySelector("section, .vf-brand-hero, .hero");
    if (!first || doc.querySelector(".vf-panel-nav, #panel-wallet")) return;
    const n = el("aside", "vfx-note");
    n.innerHTML = `<span class="vfx-note-ico" aria-hidden="true">🎁</span><span><b>Christmas on VerifyFlow.</b> OTP numbers, rentals, proxies and social boosters keep delivering automatically all through the holidays.</span><a href="/#vfx-picks">Christmas picks <span aria-hidden="true">→</span></a>`;
    first.parentNode.insertBefore(n, first.nextSibling);
  }

  /* ================================================================ */
  /* Christmas favicon                                                */
  /* ================================================================ */
  function favicon() {
    const icons = doc.querySelectorAll('link[rel~="icon"]');
    const href = "/assets/christmas/favicon-christmas.svg";
    if (icons.length) icons.forEach(l => { if (/svg|png|ico/.test(l.href)) { l.type = "image/svg+xml"; l.href = href; } });
    else { const l = el("link"); l.rel = "icon"; l.type = "image/svg+xml"; l.href = href; doc.head.appendChild(l); }
  }

  function start() {
    doc.documentElement.classList.add("vfx-ready");
    [ribbon, lights, santaHat, carousel, picks, deals, village, pageNote, snow, controls, flyby, favicon].forEach(fn => { try { fn(); } catch (e) { if (window.console) console.warn("VerifyFlow Christmas:", fn.name, e); } });
  }
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
