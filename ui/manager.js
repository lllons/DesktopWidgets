const T = window.__TAURI__;
const invoke = T ? T.core.invoke : async (c) => ({ get_settings: { enabled: true, monitor: 0, h: "right", v: "top", dx: 0, dy: 0, wake_start: 7, wake_end: 23 }, monitors: ["Display 1 · 1920×1200"] }[c] ?? false);
const $ = (id) => document.getElementById(id);
const H = ["left", "center", "right"], V = ["top", "middle", "bottom"];
const hour = (h) => `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`;
let s;

const save = () => { render(); invoke("save_settings", { settings: s }); };
const toggle = (el, on) => el.setAttribute("aria-pressed", on);

function render() {
  toggle($("enabled"), s.enabled);
  $("pad").querySelectorAll("button").forEach((b) => toggle(b, b.dataset.h === s.h && b.dataset.v === s.v));
  $("nv").textContent = `${s.dx}, ${s.dy} px`;
  $("mon").value = s.monitor; $("ws").value = s.wake_start; $("we").value = s.wake_end;
}

(async () => {
  const phrases = ["Your desktop, made calmer.", "Small widgets, big clarity.", "Glass for your desktop."];
  let i = 0;
  const hl = Headline($("hl"), phrases[0]);
  setInterval(() => hl.set(phrases[++i % phrases.length]), 8000); // 3s sweep + 5s rest

  s = await invoke("get_settings");
  $("pad").innerHTML = V.flatMap((v) => H.map((h) => `<button data-h="${h}" data-v="${v}" aria-label="${v} ${h}"></button>`)).join("");
  $("mon").innerHTML = (await invoke("monitors")).map((n, i) => `<option value="${i}">${n}</option>`).join("");
  const hours = [...Array(24).keys()].map((h) => `<option value="${h}">${hour(h)}</option>`).join("");
  $("ws").innerHTML = $("we").innerHTML = hours;

  $("enabled").onclick = () => { s.enabled = !s.enabled; save(); };
  $("pad").onclick = (e) => { const b = e.target.closest("button"); if (b) { Object.assign(s, { h: b.dataset.h, v: b.dataset.v, dx: 0, dy: 0 }); save(); } };
  document.querySelectorAll(".nudge button").forEach((b) => b.onclick = () => { const [x, y] = b.dataset.n.split(",").map(Number); s.dx += x; s.dy += y; save(); });
  $("mon").onchange = (e) => { s.monitor = +e.target.value; save(); };
  $("ws").onchange = (e) => { s.wake_start = +e.target.value; save(); };
  $("we").onchange = (e) => { s.wake_end = +e.target.value; save(); };
  $("quit").onclick = () => invoke("quit");

  const auto = $("auto");
  toggle(auto, !!(await invoke("plugin:autostart|is_enabled").catch(() => false)));
  auto.onclick = async () => {
    const on = auto.getAttribute("aria-pressed") !== "true";
    await invoke(on ? "plugin:autostart|enable" : "plugin:autostart|disable").catch(() => {});
    toggle(auto, on);
  };
  render();
})();
