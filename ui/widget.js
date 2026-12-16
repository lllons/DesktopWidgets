const T = window.__TAURI__;
const invoke = T?.core.invoke;
const $ = (id) => document.getElementById(id);
const MIN = 60000, HR = 3600000, DAY = 24 * HR;
let settings = { wake_start: 7, wake_end: 23 }, usage = null, err = null, live = false;

// ---- pacing: the "should be here" marker only advances during waking hours ----
function awake(t) {
  const d = new Date(t), h = d.getHours() + d.getMinutes() / 60, { wake_start: a, wake_end: b } = settings;
  return a < b ? h >= a && h < b : h >= a || h < b;
}
function wakeMin(a, b) {
  let n = 0;
  for (let t = Math.ceil(a / MIN) * MIN; t < b; t += MIN) if (awake(t)) n++;
  return n;
}
function pace(start, end, now) { // 0..1
  const tot = wakeMin(start, end);
  return tot ? wakeMin(start, Math.min(now, end)) / tot : Math.max(0, Math.min(1, (now - start) / (end - start)));
}
function whenPace(start, end, f) { // time at which the pace reaches fraction f
  const tot = wakeMin(start, end);
  if (!tot) return start + f * (end - start);
  let n = 0;
  for (let t = Math.ceil(start / MIN) * MIN; t < end; t += MIN) if (awake(t) && ++n >= f * tot) return t;
  return end;
}
const dayName = (t) => new Date(t).toLocaleDateString("en-US", { weekday: "long" });
const dur = (ms) => {
  const m = Math.max(0, Math.round(ms / MIN));
  const s = m >= 1440 ? `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h` : m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
  return s.replace(" ", "\u00a0"); // keep "1h 21m" on one line
};
const win = (o, len) => {
  if (!o) return { used: 0, end: null };
  const end = Date.parse(o.resets_at);
  return { used: o.utilization_precise ?? o.utilization ?? 0, end: end || null, start: end - len };
};

// ---- UI ----
const ICON = {
  clock: `<circle cx="8" cy="8" r="6.2"/><path d="M8 4.5V8l2.3 1.6"/>`,
  week: `<rect x="2" y="3.2" width="12" height="10.6" rx="2.4"/><path d="M2 6.8h12M5.4 1.8v2.6M10.6 1.8v2.6"/>`,
};
const svg = (d) => `<svg viewBox="0 0 16 16" aria-hidden="true">${d}</svg>`;
const pieHTML = (id, icon) => `
<div class="pie" id="${id}">
  <div class="dial">
    <svg viewBox="0 0 140 140" aria-hidden="true">
      <circle class="ink" cx="70" cy="70" r="48" pathLength="100"/>
      <circle class="track" cx="70" cy="70" r="48" pathLength="100"/>
      <circle class="usedink" cx="70" cy="70" r="48" pathLength="100"/>
      <circle class="used" cx="70" cy="70" r="48" pathLength="100"/>
      <line class="start" x1="70" y1="9" x2="70" y2="35"/>
      <circle class="hole" cx="70" cy="70" r="35"/>
      <circle class="paceink" cx="70" cy="70" r="64" pathLength="100"/>
      <circle class="pacearc" cx="70" cy="70" r="64" pathLength="100"/>
      <g class="tick"><line class="i" x1="70" y1="8" x2="70" y2="35"/><line class="c" x1="70" y1="8" x2="70" y2="35"/>
        <circle class="ki" cx="70" cy="6" r="8.5"/><circle class="kc" cx="70" cy="6" r="6"/><circle class="kh" cx="68" cy="4" r="1.8"/></g>
    </svg>
    <div class="num">${svg(ICON[icon])}<b><span class="n">0</span><small>%</small></b></div>
  </div>
  <div class="sub">${svg('<path d="M13 8a5 5 0 1 1-1.6-3.7M13 2.6v2.8h-2.8"/>')}<span>–</span></div>
</div>`;

function setPie(id, used, paced, sub) {
  const p = $(id), u = Math.max(0, Math.min(100, used)), k = Math.max(0, Math.min(100, paced));
  p.querySelector(".used").style.strokeDasharray = `${u} 100`;
  p.querySelector(".usedink").style.strokeDasharray = `${u ? u + 0.9 : 0} 100`;
  for (const c of ["pacearc", "paceink"]) p.querySelector("." + c).style.strokeDasharray = `${k} 100`;
  p.querySelector(".tick").style.transform = `rotate(${k * 3.6}deg)`;
  tween(p.querySelector(".n"), u);
  p.querySelector(".sub span").textContent = sub;
}

let line;
function render() {
  if (!live) return;
  const now = Date.now(), s = win(usage?.five_hour, 5 * HR), w = win(usage?.seven_day, 7 * DAY);
  if (!usage) {
    setPie("p5", 0, 0, "–"); setPie("pw", 0, 0, "–");
    line.set(err ? `Can't reach Claude: ${err} 🔌` : "Checking your usage…");
    return;
  }
  const sp = s.end ? pace(s.start, s.end, now) * 100 : 0, wp = w.end ? pace(w.start, w.end, now) * 100 : 0;
  setPie("p5", s.used, sp, s.end ? dur(s.end - now) : "–");
  setPie("pw", w.used, wp, w.end ? dur(w.end - now) : "–");
  if (!w.end) return;
  line.set(pickSentence({
    W: w.used, S: s.used, gap: w.used - wp, left: 100 - w.used,
    nowDay: dayName(now), usedDay: dayName(whenPace(w.start, w.end, Math.min(1, w.used / 100))),
    hoursToReset: (w.end - now) / HR, weekElapsed: (now - w.start) / (7 * DAY),
    sessElapsed: s.end ? (now - s.start) / (5 * HR) : 1, sessReset: s.end ? dur(s.end - now) : "",
  }, now));
}

async function refresh() {
  try { usage = T ? await invoke("get_usage") : mock(); err = null; }
  catch (e) { err = String(e); }
  render();
}

// Preview outside the app: widget.html?s=42&w=60&se=2&we=80 (session %, week %, hours into session, hours into week)
function mock() {
  const q = new URLSearchParams(location.search), n = (k, d) => +(q.get(k) ?? d), now = Date.now();
  return {
    five_hour: { utilization_precise: n("s", 42), resets_at: new Date(now + (5 - n("se", 2)) * HR).toISOString() },
    seven_day: { utilization_precise: n("w", 60), resets_at: new Date(now + (168 - n("we", 80)) * HR).toISOString() },
  };
}

// Blur the exact patch of wallpaper behind the widget so the glass looks real.
async function loadWall() {
  const d = await invoke("wallpaper");
  if (!d) return;
  const src = "data:image/jpeg;base64," + d.data, probe = new Image();
  probe.onload = () => {
    const s = Math.max(d.mw / probe.width, d.mh / probe.height), k = 1 / d.sf;
    const [dw, dh] = [probe.width * s, probe.height * s];
    for (const [id, pad] of [["wall", 16], ["desk", 0]]) { // card backdrop (blurred) and window backdrop (sharp)
      const img = new Image();
      img.src = src;
      Object.assign(img.style, {
        width: dw * k + "px", height: dh * k + "px",
        left: ((d.mw - dw) / 2 - d.x) * k - pad + "px", top: ((d.mh - dh) / 2 - d.y) * k - pad + "px",
      });
      $(id).replaceChildren(img);
    }
  };
  probe.src = src;
}

async function boot() {
  $("pies").innerHTML = pieHTML("p5", "clock") + pieHTML("pw", "week");
  line = Headline($("line"), "Checking your usage…");
  if (T) {
    const reload = async () => { settings = await invoke("get_settings"); await loadWall(); render(); };
    await reload();
    T.event.listen("layout-changed", reload);
  }
  refresh();
  setTimeout(() => { live = true; render(); }, 1300); // arcs fill once the reveal has passed
  setInterval(refresh, 60000);
  setInterval(render, 30000);
  if (T) setInterval(loadWall, 300000); // wallpaper may change
}
boot();
