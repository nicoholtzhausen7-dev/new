import { LESSONS, TRACKS, TEMPLATES } from "./lessons.js";
import { Editor, escapeHtml as esc } from "./editor.js";
import { Python } from "./python.js";
import { PanelView } from "./hmi-view.js";

const $ = (id) => document.getElementById(id);
const STORE_KEY = "pocket-python:v1";

// ─────────────── saved progress (per device) ───────────────
const store = (() => {
  let data = { done: {}, code: {}, stdin: {}, current: null, hints: {} };
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) data = { ...data, ...JSON.parse(raw) };
  } catch {
    /* storage unavailable: progress lasts for this visit only */
  }
  return {
    data,
    save() {
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify(data));
      } catch {
        /* ignore */
      }
    },
  };
})();

// ─────────────── Python engine ───────────────
const engineEl = $("engine");
function setEngine(state, detail) {
  engineEl.dataset.state = state;
  const text = engineEl.querySelector("span");
  if (state === "loading") text.textContent = "Starting Python…";
  else if (state === "ready") text.textContent = "Python ready";
  else text.textContent = "Python failed to load";
  if (state === "error") engineEl.title = detail || "";
}

const outputEl = $("output");
let outputFresh = true;
function writeOut(kind, text) {
  if (outputFresh) {
    outputEl.textContent = "";
    outputFresh = false;
  }
  const span = document.createElement("span");
  if (kind === "stderr") span.className = "err";
  span.textContent = text;
  outputEl.append(span);
  outputEl.scrollTop = outputEl.scrollHeight;
}

const config = window.POCKET_CONFIG || {};
const py = new Python({
  base: new URL(config.pyodideBase || "https://cdn.jsdelivr.net/npm/pyodide@0.26.4/", location.href).href,
  stdlibScript: config.pyodideStdlibScript ? new URL(config.pyodideStdlibScript, location.href).href : undefined,
  onStatus: setEngine,
  onStream: (kind, text) => writeOut(kind, text),
});

// ─────────────── current item (lesson or template) ───────────────
let current = null; // {type, item}

function lessonIndex(id) {
  return LESSONS.findIndex((l) => l.id === id);
}
function itemKey(c) {
  return `${c.type}:${c.item.id}`;
}

function open(type, id, { go = true } = {}) {
  const item = type === "lesson" ? LESSONS.find((l) => l.id === id) : TEMPLATES.find((t) => t.id === id);
  if (!item) return;
  if (current) saveCode();
  stopProgram();
  current = { type, item };
  store.data.current = { type, id };
  store.save();

  const isLesson = type === "lesson";
  $("ctx-track").textContent = isLesson ? `${TRACKS.find((t) => t.id === item.track).name} · ${lessonIndex(id) + 1} of ${LESSONS.length}` : "Playground";
  $("ctx-title").textContent = isLesson ? item.title : item.name;
  $("lesson").hidden = !isLesson;
  $("prev").hidden = $("next").hidden = !isLesson;
  $("test").hidden = !isLesson;
  if (isLesson) {
    $("lesson-body").innerHTML = item.body;
    $("lesson-task").innerHTML = item.task;
    $("prev").disabled = lessonIndex(id) === 0;
    $("next").disabled = lessonIndex(id) === LESSONS.length - 1;
    $("lesson").open = !store.data.done[id];
    renderHints();
  }

  editor.given = isLesson && item.setup ? [...item.setup.matchAll(/^([A-Za-z_]\w*)\s*=/gm)].map((m) => m[1]) : [];
  const saved = store.data.code[itemKey(current)];
  editor.value = saved ?? (isLesson ? item.starter : item.code);
  $("stdin").value = store.data.stdin[itemKey(current)] ?? item.stdin ?? "";
  updateStdinBox();

  outputEl.innerHTML = `<span class="dim">Press Run to see what your program prints.</span>`;
  outputFresh = true;
  $("tests").innerHTML = `<li class="dim">${isLesson ? "Press Test to check your code against the task." : "Playground code has no tests. Write your own with assert."}</li>`;
  $("tests-count").textContent = "";
  $("done-banner").hidden = true;
  $("reset-confirm").hidden = true;
  panels.forEach((p) => p.update(null));
  lastSnapshot = null;
  selectTab("output");
  editor.setProblems([]);
  scheduleCheck();
  if (go) location.hash = "code";
}

function saveCode() {
  if (!current) return;
  store.data.code[itemKey(current)] = editor.value;
  store.data.stdin[itemKey(current)] = $("stdin").value;
  store.save();
}

// ─────────────── hints ───────────────
function renderHints() {
  const item = current.item;
  const shown = store.data.hints[item.id] || 0;
  $("hints").innerHTML = item.hints
    .slice(0, shown)
    .map((h, i) => `<p><span class="eyebrow">Hint ${i + 1}</span><code>${esc(h)}</code></p>`)
    .join("");
  const btn = $("hint-btn");
  btn.hidden = shown >= item.hints.length;
  btn.textContent = shown ? `Show another hint (${shown + 1} of ${item.hints.length})` : `Show a hint (1 of ${item.hints.length})`;
}
$("hint-btn").addEventListener("click", () => {
  const id = current.item.id;
  store.data.hints[id] = (store.data.hints[id] || 0) + 1;
  store.save();
  renderHints();
});

// ─────────────── editor and live checks ───────────────
let checkTimer = null;
let saveTimer = null;
const editor = new Editor($("editor"), {
  onChange: () => {
    scheduleCheck();
    updateStdinBox();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveCode, 400);
  },
  onRun: () => runProgram(false),
});

function scheduleCheck() {
  clearTimeout(checkTimer);
  checkTimer = setTimeout(async () => {
    const code = editor.value;
    try {
      const res = await py.check(code, current?.type === "lesson" ? current.item.setup || "" : "");
      if (code !== editor.value) return; // stale
      editor.setProblems(res.problems);
      renderProblems(res.problems);
    } catch {
      /* engine restarting */
    }
  }, 450);
}

function renderProblems(problems) {
  const el = $("problems");
  if (!problems.length) {
    el.innerHTML = editor.value.trim() ? `<li class="ok">No problems spotted</li>` : "";
    return;
  }
  el.innerHTML = problems
    .map(
      (p) =>
        `<li class="p-${p.level}">${p.line ? `<button type="button" data-line="${p.line}">Line ${p.line}</button>` : `<span class="p-tag">Tip</span>`}<span>${esc(p.message)}</span></li>`
    )
    .join("");
}
$("problems").addEventListener("click", (e) => {
  const b = e.target.closest("[data-line]");
  if (b) editor.focusLine(Number(b.dataset.line));
});

function updateStdinBox() {
  const uses = /\binput\s*\(/.test(editor.value);
  const box = $("stdin-box");
  box.hidden = !uses && !$("stdin").value;
  if (uses && !box.dataset.opened) {
    box.open = true;
    box.dataset.opened = "1";
  }
}
$("stdin").addEventListener("input", () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveCode, 400);
});

// Dock the suggestion bar above the phone keyboard while typing.
const typingBar = $("typing-bar");
const coarse = matchMedia("(pointer: coarse)");
function placeBar() {
  const docked = coarse.matches && document.activeElement === $("code");
  typingBar.classList.toggle("docked", docked);
  document.body.classList.toggle("typing-docked", docked);
  if (!docked) {
    typingBar.style.bottom = "";
    return;
  }
  const vv = window.visualViewport;
  const offset = vv ? Math.max(0, window.innerHeight - (vv.height + vv.offsetTop)) : 0;
  typingBar.style.bottom = `${offset}px`;
}
$("code").addEventListener("focus", placeBar);
$("code").addEventListener("blur", () => setTimeout(placeBar, 50));
window.visualViewport?.addEventListener("resize", placeBar);
window.visualViewport?.addEventListener("scroll", placeBar);

// ─────────────── running ───────────────
let running = false;
let timers = [];
let lastSnapshot = null;
let tickBusy = new Set();

const panels = [
  new PanelView($("panel-inline"), { onEvent: sendEvent }),
  new PanelView($("panel-full"), { onEvent: sendEvent }),
];

function showSnapshot(snap) {
  lastSnapshot = snap;
  panels.forEach((p) => p.update(snap));
  const n = snap?.widgets?.length || 0;
  $("tab-panel").textContent = n ? `Panel (${n})` : "Panel";
}

function setRunning(on) {
  running = on;
  $("run").disabled = on;
  $("test").disabled = on;
  $("stop").disabled = !on && !timers.length;
  $("panel-stop").disabled = !on && !timers.length;
  panels.forEach((p) => p.setRunning(on || timers.length > 0));
}

function stopTimers() {
  timers.forEach((t) => clearInterval(t));
  timers = [];
  tickBusy.clear();
  setRunning(running);
}

function stopProgram() {
  const wasRunning = running;
  stopTimers();
  if (wasRunning) py.restart();
  setRunning(false);
}

function showError(error) {
  const div = document.createElement("div");
  div.className = "error";
  const where = error.line ? ` on line ${error.line}` : "";
  div.innerHTML = `<strong>${esc(error.type)}${where}</strong><code>${esc(error.message)}</code>${error.friendly ? `<p>${esc(error.friendly)}</p>` : ""}${error.tip ? `<p class="tip">${esc(error.tip)}</p>` : ""}${error.line ? `<button type="button" class="btn btn-quiet" data-line="${error.line}">Go to line ${error.line}</button>` : ""}`;
  if (outputFresh) {
    outputEl.textContent = "";
    outputFresh = false;
  }
  outputEl.append(div);
  if (error.line) editor.setProblems([...editor.problems.filter((p) => p.line !== error.line), { line: error.line, level: "error", message: error.message }]);
}
outputEl.addEventListener("click", (e) => {
  const b = e.target.closest("[data-line]");
  if (b) {
    location.hash = "code";
    editor.focusLine(Number(b.dataset.line));
  }
});

async function runProgram(withTests) {
  if (!current || running) return;
  saveCode();
  stopTimers();
  setRunning(true);
  outputEl.textContent = "";
  outputFresh = false;
  const started = performance.now();
  if (!py.ready) writeOut("info", "Starting Python. The first time can take 10–20 seconds…\n");
  const isLesson = current.type === "lesson";
  const lesson = current.item;
  try {
    const res = await py.run(editor.value, {
      setup: isLesson ? lesson.setup || "" : "",
      stdin: $("stdin").value,
      tests: withTests && isLesson ? lesson.tests : null,
    });
    setRunning(false);
    if (res.error) showError(res.error);
    const ms = Math.round(performance.now() - started);
    const footer = document.createElement("span");
    footer.className = "dim";
    footer.textContent = `${outputEl.textContent.endsWith("\n") || !outputEl.textContent ? "" : "\n"}— finished in ${ms} ms${res.error ? " with an error" : ""}`;
    outputEl.append(footer);
    showSnapshot(res.hmi);
    if (!res.error && res.hmi.timers.length && !withTests) startTimers(res.hmi.timers);

    if (res.tests) {
      renderTests(res.tests);
      selectTab("tests");
    } else if (res.hmi.widgets.length && !res.error) {
      selectTab("panel");
    } else {
      selectTab("output");
    }
  } catch (err) {
    setRunning(false);
    if (err.timeout) {
      showError({ type: "Stopped", message: "Your program ran for more than 10 seconds.", friendly: "This usually means a while loop never ends. Check that the loop condition can become False, or that there is a break.", line: null });
    } else if (err.stopped) {
      writeOut("info", "\n— stopped");
    } else {
      showError({ type: "Engine error", message: err.message, friendly: "Python could not run. Check your internet connection, then reload the page.", line: null });
    }
    selectTab("output");
  }
}

function startTimers(list) {
  for (const t of list) {
    const handle = setInterval(async () => {
      if (tickBusy.has(t.id)) return;
      tickBusy.add(t.id);
      try {
        const res = await py.tick(t.id);
        showSnapshot(res.hmi);
        if (res.error) {
          stopTimers();
          selectTab("output");
          showError(res.error);
        }
      } catch {
        stopTimers();
      } finally {
        tickBusy.delete(t.id);
      }
    }, Math.max(200, t.interval * 1000));
    timers.push(handle);
  }
  setRunning(false);
}

async function sendEvent(label, value) {
  try {
    const res = await py.event(label, value);
    showSnapshot(res.hmi);
    if (res.error) showError(res.error);
  } catch (err) {
    if (err.timeout) showError({ type: "Stopped", message: `The ${label} handler ran for too long.`, friendly: "Check for a loop that never ends inside that function.", line: null });
  }
}

function renderTests(results) {
  const passed = results.filter((r) => r.passed).length;
  $("tests-count").textContent = `${passed}/${results.length}`;
  $("tests").innerHTML = results
    .map(
      (r) =>
        `<li class="${r.passed ? "pass" : "fail"}"><span class="pill">${r.passed ? "Pass" : "Fail"}</span><div><b>${esc(r.name)}</b>${r.message ? `<p>${esc(r.message)}</p>` : ""}</div></li>`
    )
    .join("");
  const all = results.length && passed === results.length;
  if (all && current.type === "lesson") {
    const id = current.item.id;
    const first = !store.data.done[id];
    store.data.done[id] = true;
    store.save();
    renderLearn();
    const idx = lessonIndex(id);
    const last = idx === LESSONS.length - 1;
    $("done-text").textContent = last ? "That was the last lesson. Try the Pump station template in the Playground." : first ? "Every check passed. Progress saved." : "Every check passed again.";
    $("done-next").textContent = last ? "Open the Playground" : `Next: ${LESSONS[idx + 1].title}`;
    $("done-banner").hidden = false;
  } else {
    $("done-banner").hidden = true;
  }
}

$("run").addEventListener("click", () => runProgram(false));
$("test").addEventListener("click", () => runProgram(true));
$("stop").addEventListener("click", stopProgram);
$("panel-stop").addEventListener("click", stopProgram);
$("panel-run").addEventListener("click", () => runProgram(false));
$("reset").addEventListener("click", () => ($("reset-confirm").hidden = false));
$("reset-no").addEventListener("click", () => ($("reset-confirm").hidden = true));
$("reset-yes").addEventListener("click", () => {
  const it = current.item;
  editor.value = current.type === "lesson" ? it.starter : it.code;
  $("reset-confirm").hidden = true;
  saveCode();
  scheduleCheck();
});
$("prev").addEventListener("click", () => open("lesson", LESSONS[lessonIndex(current.item.id) - 1].id));
$("next").addEventListener("click", () => open("lesson", LESSONS[lessonIndex(current.item.id) + 1].id));
$("done-next").addEventListener("click", () => {
  const idx = lessonIndex(current.item.id);
  if (idx === LESSONS.length - 1) location.hash = "learn";
  else open("lesson", LESSONS[idx + 1].id);
});

// ─────────────── output tabs ───────────────
function selectTab(name) {
  for (const t of document.querySelectorAll(".tabs [role=tab]")) {
    const on = t.dataset.tab === name;
    t.setAttribute("aria-selected", on ? "true" : "false");
    $(`pane-${t.dataset.tab}`).hidden = !on;
  }
}
document.querySelector(".tabs").addEventListener("click", (e) => {
  const t = e.target.closest("[role=tab]");
  if (t) selectTab(t.dataset.tab);
});

// ─────────────── Learn screen ───────────────
function nextLesson() {
  return LESSONS.find((l) => !store.data.done[l.id]) || null;
}

function renderLearn() {
  const done = LESSONS.filter((l) => store.data.done[l.id]).length;
  $("progress-fill").style.width = `${(done / LESSONS.length) * 100}%`;
  $("progress-text").textContent = `${done} of ${LESSONS.length} lessons done`;
  const nxt = nextLesson();
  const btn = $("continue");
  if (!done) btn.textContent = "Start the first lesson";
  else if (nxt) btn.textContent = `Continue: ${nxt.title}`;
  else btn.textContent = "All done. Open the Playground";
  btn.onclick = () => (nxt ? open("lesson", nxt.id) : open("template", "station"));

  $("tracks").innerHTML = TRACKS.map((t) => {
    const ls = LESSONS.filter((l) => l.track === t.id);
    const d = ls.filter((l) => store.data.done[l.id]).length;
    return `<section class="track"><header class="track-head"><h2>${esc(t.name)}</h2><p>${esc(t.blurb)}</p><span class="track-count">${d}/${ls.length}</span></header>
      <ol class="lesson-list">${ls
        .map((l) => {
          const state = store.data.done[l.id] ? "done" : store.data.code[`lesson:${l.id}`] != null ? "started" : "new";
          const label = state === "done" ? "Done" : state === "started" ? "Started" : "";
          return `<li><button type="button" data-lesson="${l.id}" class="row row-${state}"><span class="row-n">${lessonIndex(l.id) + 1}</span><span class="row-t">${esc(l.title)}</span>${label ? `<span class="state state-${state}">${label}</span>` : ""}</button></li>`;
        })
        .join("")}</ol></section>`;
  }).join("");

  $("templates").innerHTML = TEMPLATES.map(
    (t) => `<li><button type="button" data-template="${t.id}" class="row"><span class="row-t">${esc(t.name)}<small>${esc(t.note)}</small></span></button></li>`
  ).join("");
}
$("view-learn").addEventListener("click", (e) => {
  const l = e.target.closest("[data-lesson]");
  if (l) return open("lesson", l.dataset.lesson);
  const t = e.target.closest("[data-template]");
  if (t) open("template", t.dataset.template);
});

// ─────────────── routing ───────────────
function route() {
  const name = (location.hash || "#learn").slice(1);
  const view = ["learn", "code", "panel"].includes(name) ? name : "learn";
  for (const v of ["learn", "code", "panel"]) $(`view-${v}`).hidden = v !== view;
  for (const a of document.querySelectorAll(".tabbar a")) a.toggleAttribute("aria-current", a.dataset.view === view);
  if (view === "code" && !current) open("lesson", (nextLesson() || LESSONS[0]).id, { go: false });
  if (view === "learn") renderLearn();
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", route);
window.addEventListener("pagehide", saveCode);

// Restore the last thing the learner had open.
const last = store.data.current;
if (last) open(last.type, last.id, { go: false });
renderLearn();
route();

// Offline support where it is allowed (not inside sandboxed previews).
if ("serviceWorker" in navigator && location.protocol === "https:" && !config.noServiceWorker) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

// For automated tests.
window.__pocket = { py, editor, open, runProgram, LESSONS, TEMPLATES, store };
