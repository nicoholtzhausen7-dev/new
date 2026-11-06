// Draws the operator panel from a snapshot sent by Python.
// Elements are kept per label so a slider being dragged is not rebuilt.

import { escapeHtml as esc } from "./editor.js";

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const fmt = (v) => (typeof v === "number" ? (Number.isInteger(v) ? String(v) : v.toFixed(Math.abs(v) < 10 ? 2 : 1)) : String(v));

export class PanelView {
  constructor(root, { onEvent }) {
    this.root = root;
    this.onEvent = onEvent;
    this.nodes = new Map();
    root.innerHTML = `<header class="pv-head"><h2 class="pv-title"></h2><span class="pv-live" hidden>Live</span></header><div class="pv-grid"></div><p class="pv-empty">No panel yet. Run a program that uses <code>hmi</code>, such as a lesson in “Build a phone HMI”.</p>`;
    this.grid = root.querySelector(".pv-grid");
    this.titleEl = root.querySelector(".pv-title");
    this.liveEl = root.querySelector(".pv-live");
    this.emptyEl = root.querySelector(".pv-empty");
    this.grid.addEventListener("click", (e) => {
      const b = e.target.closest("[data-press]");
      if (!b) return;
      const label = b.closest(".w").dataset.label;
      if (b.classList.contains("w-switch-btn")) this.onEvent(label, b.getAttribute("aria-checked") !== "true");
      else this.onEvent(label, null);
    });
    this.grid.addEventListener("change", (e) => {
      const input = e.target.closest("input[type=range]");
      if (!input) return;
      this.onEvent(input.closest(".w").dataset.label, Number(input.value));
    });
    this.grid.addEventListener("input", (e) => {
      const input = e.target.closest("input[type=range]");
      if (!input) return;
      input.closest(".w").querySelector(".w-num").textContent = fmt(Number(input.value));
    });
  }

  update(snap) {
    const widgets = snap?.widgets || [];
    this.titleEl.textContent = snap?.title || (widgets.length ? "Panel" : "");
    this.liveEl.hidden = !(snap?.timers?.length) || !this.running;
    this.emptyEl.hidden = widgets.length > 0;
    const keep = new Set();
    let prev = null;
    for (const w of widgets) {
      keep.add(w.label);
      let node = this.nodes.get(w.label);
      if (!node || node.dataset.kind !== w.kind) {
        const fresh = this.create(w);
        if (node) node.replaceWith(fresh);
        node = fresh;
        this.nodes.set(w.label, node);
      }
      this.fill(node, w);
      const want = prev ? prev.nextSibling : this.grid.firstChild;
      if (want !== node) this.grid.insertBefore(node, want);
      prev = node;
    }
    for (const [label, node] of this.nodes) {
      if (!keep.has(label)) {
        node.remove();
        this.nodes.delete(label);
      }
    }
  }

  setRunning(on) {
    this.running = on;
    this.liveEl.hidden = !on;
  }

  create(w) {
    const el = document.createElement("div");
    el.className = `w w-${w.kind}`;
    el.dataset.kind = w.kind;
    el.dataset.label = w.label;
    const label = `<div class="w-label">${esc(w.label)}</div>`;
    switch (w.kind) {
      case "gauge":
        el.innerHTML = `${label}<svg viewBox="0 0 120 74" class="g-svg" aria-hidden="true">
          <path class="g-track" d="M12 66 A48 48 0 0 1 108 66" />
          <path class="g-fill" d="M12 66 A48 48 0 0 1 108 66" pathLength="100" />
          <line class="g-needle" x1="60" y1="66" x2="60" y2="24" />
          <circle class="g-hub" cx="60" cy="66" r="4" /></svg>
          <div class="w-read"><span class="w-num"></span><span class="w-unit"></span></div>
          <div class="w-range"><span class="r-min"></span><span class="r-max"></span></div>`;
        break;
      case "tank":
        el.innerHTML = `${label}<div class="tk"><div class="tk-fill"></div><div class="tk-ticks"><i></i><i></i><i></i></div></div>
          <div class="w-read"><span class="w-num"></span><span class="w-unit"></span></div>`;
        break;
      case "trend":
        el.innerHTML = `${label}<svg viewBox="0 0 200 64" preserveAspectRatio="none" class="tr-svg" aria-hidden="true">
          <line class="tr-grid" x1="0" y1="16" x2="200" y2="16" /><line class="tr-grid" x1="0" y1="32" x2="200" y2="32" /><line class="tr-grid" x1="0" y1="48" x2="200" y2="48" />
          <path class="tr-area" /><path class="tr-line" /></svg>
          <div class="w-read"><span class="w-num"></span><span class="w-range-inline"></span></div>`;
        break;
      case "indicator":
        el.innerHTML = `<span class="lamp" aria-hidden="true"></span>${label}<span class="ind-state"></span>`;
        break;
      case "text":
        el.innerHTML = `${label}<div class="w-val"></div>`;
        break;
      case "button":
        el.innerHTML = `<button type="button" class="w-btn" data-press>${esc(w.label)}</button>`;
        break;
      case "switch":
        el.innerHTML = `${label}<button type="button" role="switch" class="w-switch-btn" data-press aria-checked="false"><span class="knob"></span></button><span class="ind-state"></span>`;
        break;
      case "slider":
        el.innerHTML = `${label}<div class="w-read"><span class="w-num"></span></div><input type="range" aria-label="${esc(w.label)}" /><div class="w-range"><span class="r-min"></span><span class="r-max"></span></div>`;
        break;
      default:
        el.innerHTML = `${label}<div class="w-val"></div>`;
    }
    return el;
  }

  fill(el, w) {
    const q = (s) => el.querySelector(s);
    switch (w.kind) {
      case "gauge": {
        const frac = clamp((w.value - w.min) / ((w.max - w.min) || 1), 0, 1);
        q(".g-fill").style.strokeDasharray = `${frac * 100} 100`;
        q(".g-needle").style.transform = `rotate(${frac * 180 - 90}deg)`;
        q(".w-num").textContent = fmt(w.value);
        q(".w-unit").textContent = w.unit || "";
        q(".r-min").textContent = fmt(w.min);
        q(".r-max").textContent = fmt(w.max);
        const state = w.alarm != null && w.value >= w.alarm ? "alarm" : w.warn != null && w.value >= w.warn ? "warn" : "normal";
        el.dataset.state = state;
        break;
      }
      case "tank": {
        const frac = clamp((w.value - w.min) / ((w.max - w.min) || 1), 0, 1);
        q(".tk-fill").style.height = `${frac * 100}%`;
        q(".w-num").textContent = fmt(w.value);
        q(".w-unit").textContent = w.unit || "";
        break;
      }
      case "trend": {
        const h = w.history || [];
        const span = (w.max - w.min) || 1;
        const n = Math.max(2, h.length);
        const pts = h.map((v, i) => [(i / (n - 1)) * 200, 62 - clamp((v - w.min) / span, 0, 1) * 60]);
        if (pts.length === 1) pts.push([200, pts[0][1]]);
        const d = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ");
        q(".tr-line").setAttribute("d", d);
        q(".tr-area").setAttribute("d", pts.length ? `${d} L${pts[pts.length - 1][0].toFixed(1)} 64 L0 64 Z` : "");
        q(".w-num").textContent = fmt(w.value);
        q(".w-range-inline").textContent = `${fmt(w.min)}–${fmt(w.max)}`;
        break;
      }
      case "indicator":
        el.dataset.on = w.value ? "true" : "false";
        el.dataset.color = w.color;
        q(".ind-state").textContent = w.value ? "ON" : "OFF";
        break;
      case "text":
        q(".w-val").textContent = w.value;
        break;
      case "switch":
        q(".w-switch-btn").setAttribute("aria-checked", w.value ? "true" : "false");
        q(".w-switch-btn").setAttribute("aria-label", w.label);
        q(".ind-state").textContent = w.value ? "ON" : "OFF";
        el.dataset.on = w.value ? "true" : "false";
        break;
      case "slider": {
        const input = q("input");
        input.min = w.min;
        input.max = w.max;
        input.step = w.step || 1;
        if (document.activeElement !== input) input.value = w.value;
        q(".w-num").textContent = fmt(w.value);
        q(".r-min").textContent = fmt(w.min);
        q(".r-max").textContent = fmt(w.max);
        break;
      }
    }
  }
}
