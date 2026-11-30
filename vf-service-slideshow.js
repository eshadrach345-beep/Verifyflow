"use strict";
// Home page service slideshow.
// The banner artwork is pre-rendered from VerifyFlow_Slideshow_Banners.pdf into
// small WebP images (assets/slides/slide-N-760.webp for phones and -1376.webp for
// larger screens). Only the visible slide and the next one are downloaded, so the
// page no longer loads PDF.js and the full PDF on every visit.
(() => {
  const root = document.querySelector(".vf-service-slideshow");
  if (!root) return;
  const slides = [...root.querySelectorAll(".vf-slide")];
  const dots = root.querySelector(".vf-slide-dots");
  if (!slides.length || !dots) return;

  const ARTWORK_COUNT = 8;
  let index = 0;
  let timer = null;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const requested = new Set();

  function artworkWidth() {
    const width = root.getBoundingClientRect().width || 1100;
    const density = Math.min(window.devicePixelRatio || 1, 1.5);
    return width * density <= 800 ? 760 : 1376;
  }

  function loadArtwork(i) {
    if (i < 0 || i >= Math.min(slides.length, ARTWORK_COUNT) || requested.has(i)) return;
    requested.add(i);
    const src = "/assets/slides/slide-" + (i + 1) + "-" + artworkWidth() + ".webp";
    const image = new Image();
    image.decoding = "async";
    image.onload = () => {
      slides[i].style.backgroundImage = 'url("' + src + '")';
      slides[i].style.backgroundSize = "100% 100%";
      slides[i].style.backgroundPosition = "center";
      slides[i].classList.add("vf-slide-rendered");
    };
    image.onerror = () => {
      requested.delete(i);
      console.warn("VerifyFlow service artwork could not be loaded; accessible slide titles remain available.");
    };
    image.src = src;
  }

  slides.forEach((slide, i) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "vf-slide-dot";
    button.setAttribute("aria-label", "Show service slide " + (i + 1));
    button.addEventListener("click", () => show(i, true));
    dots.appendChild(button);
  });
  const buttons = [...dots.children];

  function show(next, reset) {
    index = (next + slides.length) % slides.length;
    slides.forEach((slide, i) => {
      const active = i === index;
      slide.classList.toggle("is-active", active);
      slide.tabIndex = active ? 0 : -1;
    });
    buttons.forEach((button, i) => button.setAttribute("aria-current", String(i === index)));
    loadArtwork(index);
    loadArtwork((index + 1) % slides.length);
    if (reset) restart();
  }
  function stop() {
    if (timer) window.clearInterval(timer);
    timer = null;
  }
  function start() {
    if (!reduced && !document.hidden && !timer) timer = window.setInterval(() => show(index + 1, false), 5000);
  }
  function restart() {
    stop();
    start();
  }

  const prev = root.querySelector(".prev");
  const next = root.querySelector(".next");
  if (prev) prev.addEventListener("click", () => show(index - 1, true));
  if (next) next.addEventListener("click", () => show(index + 1, true));
  root.addEventListener("mouseenter", stop);
  root.addEventListener("mouseleave", start);
  root.addEventListener("focusin", stop);
  root.addEventListener("focusout", start);
  document.addEventListener("visibilitychange", () => (document.hidden ? stop() : start()));
  show(0, false);
  start();
})();
