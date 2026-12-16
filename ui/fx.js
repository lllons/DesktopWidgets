// Headline sweep: set(text) wipes the old phrase away and reveals the new one. Plain white at rest.
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
const REVEAL_MS = 1800; // first sweep waits for the page reveal

function Headline(root, text) {
  root.innerHTML = "<span></span>";
  let cur = root.firstElementChild, shown = text, busy = false, next = null;
  cur.textContent = text;
  const ready = new Promise((r) => setTimeout(r, REDUCED ? 0 : REVEAL_MS));
  async function set(t) {
    if (t === shown) return;
    if (busy) { next = t; return; }
    await ready;
    shown = t;
    if (REDUCED) { cur.textContent = t; return; }
    busy = true;
    const inc = document.createElement("span");
    inc.className = "in";
    inc.setAttribute("aria-hidden", "true");
    inc.textContent = t;
    cur.classList.add("out");
    root.appendChild(inc);
    inc.addEventListener("animationend", () => {
      cur.textContent = t;
      cur.classList.remove("out");
      inc.remove();
      busy = false;
      if (next !== null) { const n = next; next = null; set(n); }
    }, { once: true });
  }
  return { set };
}

// Number tween for smooth counters.
function tween(el, to, fmt = (v) => Math.round(v)) {
  const from = parseFloat(el.dataset.v ?? "0") || 0;
  el.dataset.v = to;
  if (REDUCED || from === to) { el.textContent = fmt(to); return; }
  const t0 = performance.now();
  (function step(t) {
    const k = Math.min(1, (t - t0) / 1400), e = 1 - Math.pow(1 - k, 4);
    el.textContent = fmt(from + (to - from) * e);
    if (k < 1) requestAnimationFrame(step);
  })(t0);
}
