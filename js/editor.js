// A phone-friendly code editor: a textarea over a highlighted <pre>,
// with auto-indent, a row of coding keys and live suggestion chips.

import { highlight } from "./highlight.js";
import { completions, signatureAt, expandSnippet } from "./suggest.js";

const INDENT = "    ";

export class Editor {
  constructor(root, { onChange, onRun } = {}) {
    this.root = root;
    this.onChange = onChange || (() => {});
    this.onRun = onRun || (() => {});
    this.given = [];
    this.problems = [];

    this.ta = root.querySelector("textarea");
    this.pre = root.querySelector(".ed-hl");
    this.code = root.querySelector(".ed-hl code");
    this.marks = root.querySelector(".ed-marks");
    this.gutter = root.querySelector(".ed-gutter");
    this.chips = document.getElementById("suggest-chips");
    this.sig = document.getElementById("suggest-sig");
    this.keys = document.getElementById("keys");
    this.toolbar = document.getElementById("typing-bar");

    this.ta.addEventListener("input", () => this.changed());
    this.ta.addEventListener("scroll", () => this.syncScroll());
    this.ta.addEventListener("keydown", (e) => this.keydown(e));
    this.ta.addEventListener("click", () => this.refreshSuggestions());
    this.ta.addEventListener("keyup", (e) => {
      if (e.key.startsWith("Arrow") || e.key === "Home" || e.key === "End") this.refreshSuggestions();
    });
    document.addEventListener("selectionchange", () => {
      if (document.activeElement === this.ta) this.refreshSuggestions();
    });
    this.ta.addEventListener("focus", () => this.root.classList.add("focused"));
    this.ta.addEventListener("blur", () => this.root.classList.remove("focused"));

    // Keep focus in the textarea when tapping toolbar buttons, so the phone keyboard stays open.
    for (const bar of [this.chips, this.keys]) {
      bar.addEventListener("pointerdown", (e) => {
        if (e.target.closest("button")) e.preventDefault();
      });
      bar.addEventListener("mousedown", (e) => {
        if (e.target.closest("button")) e.preventDefault();
      });
    }
    this.keys.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (b) this.key(b.dataset.key);
    });
    this.chips.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      const item = this.items[Number(b.dataset.i)];
      if (item) this.accept(item);
    });

    this.render();
  }

  get value() {
    return this.ta.value;
  }

  set value(v) {
    this.ta.value = v;
    this.ta.setSelectionRange(v.length, v.length);
    this.render();
    this.refreshSuggestions();
  }

  focusLine(line) {
    const lines = this.ta.value.split("\n");
    let pos = 0;
    for (let i = 0; i < Math.min(line - 1, lines.length); i++) pos += lines[i].length + 1;
    const end = pos + (lines[line - 1] || "").length;
    this.ta.focus();
    this.ta.setSelectionRange(end, end);
    const lh = parseFloat(getComputedStyle(this.ta).lineHeight) || 24;
    this.ta.scrollTop = Math.max(0, (line - 3) * lh);
    this.syncScroll();
  }

  changed() {
    this.render();
    this.refreshSuggestions();
    this.onChange(this.ta.value);
  }

  render() {
    const v = this.ta.value;
    // A trailing space keeps the last empty line the same height as in the textarea.
    this.code.innerHTML = highlight(v) + "\n ";
    const count = v.split("\n").length;
    const bad = new Map();
    for (const p of this.problems) if (p.line) bad.set(p.line, p.level === "error" || bad.get(p.line) === "error" ? "error" : p.level);
    let g = "";
    for (let i = 1; i <= count; i++) g += `<span class="${bad.has(i) ? "ln-" + bad.get(i) : ""}">${i}</span>`;
    this.gutter.firstElementChild.innerHTML = g;
    let marks = "";
    for (const [line, level] of bad) if (line <= count) marks += `<div class="mark mark-${level}" style="--ln:${line - 1}"></div>`;
    this.marks.innerHTML = marks;
    this.syncScroll();
  }

  setProblems(problems) {
    this.problems = problems || [];
    this.render();
  }

  syncScroll() {
    const { scrollTop, scrollLeft } = this.ta;
    this.pre.scrollTop = scrollTop;
    this.pre.scrollLeft = scrollLeft;
    this.gutter.firstElementChild.style.transform = `translateY(${-scrollTop}px)`;
  }

  // ── editing helpers ──
  insert(text, { replaceBefore = 0, cursorAt = null } = {}) {
    const ta = this.ta;
    ta.focus();
    const start = ta.selectionStart - replaceBefore;
    const end = ta.selectionEnd;
    ta.setSelectionRange(start, end);
    let ok = false;
    try {
      ok = document.execCommand("insertText", false, text);
    } catch {
      ok = false;
    }
    if (!ok || ta.value.slice(start, start + text.length) !== text) {
      ta.setRangeText(text, start, end, "end");
    }
    if (cursorAt != null) ta.setSelectionRange(start + cursorAt, start + cursorAt);
    this.changed();
  }

  currentLine() {
    const v = this.ta.value;
    const pos = this.ta.selectionStart;
    const start = v.lastIndexOf("\n", pos - 1) + 1;
    let end = v.indexOf("\n", pos);
    if (end < 0) end = v.length;
    return { start, end, text: v.slice(start, end), before: v.slice(start, pos) };
  }

  newline() {
    const { before } = this.currentLine();
    let indent = /^ */.exec(before)[0];
    const trimmed = before.replace(/#.*$/, "").trimEnd();
    if (trimmed.endsWith(":")) indent += INDENT;
    else if (/^\s*(return|break|continue|pass|raise)\b/.test(before)) indent = indent.slice(INDENT.length);
    this.insert("\n" + indent);
  }

  indentLine(dir) {
    const ta = this.ta;
    const { start, text } = this.currentLine();
    const caret = ta.selectionStart;
    if (dir > 0) {
      ta.setSelectionRange(start, start);
      this.insert(INDENT);
      ta.setSelectionRange(caret + INDENT.length, caret + INDENT.length);
    } else {
      const n = Math.min(INDENT.length, /^ */.exec(text)[0].length);
      if (!n) return;
      ta.focus();
      ta.setSelectionRange(start + n, start + n);
      this.insert("", { replaceBefore: n });
      const c = Math.max(start, caret - n);
      ta.setSelectionRange(c, c);
    }
    this.refreshSuggestions();
  }

  keydown(e) {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      this.onRun();
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      this.newline();
    } else if (e.key === "Tab") {
      e.preventDefault();
      if (!e.shiftKey && this.items?.length && this.prefix) this.accept(this.items[0]);
      else this.indentLine(e.shiftKey ? -1 : 1);
    } else if (e.key === "Backspace" && this.ta.selectionStart === this.ta.selectionEnd) {
      const { before } = this.currentLine();
      if (before.length && /^ +$/.test(before)) {
        e.preventDefault();
        const n = before.length % INDENT.length || INDENT.length;
        this.insert("", { replaceBefore: n });
      }
    }
  }

  key(k) {
    const ta = this.ta;
    const pairs = { "()": 1, "[]": 1, "{}": 1, '""': 1, "''": 1 };
    switch (k) {
      case "tab": this.indentLine(1); return;
      case "untab": this.indentLine(-1); return;
      case "left": ta.focus(); ta.setSelectionRange(Math.max(0, ta.selectionStart - 1), Math.max(0, ta.selectionStart - 1)); this.refreshSuggestions(); return;
      case "right": { ta.focus(); const p = Math.min(ta.value.length, ta.selectionEnd + 1); ta.setSelectionRange(p, p); this.refreshSuggestions(); return; }
      case "enter": this.newline(); return;
      case "undo": ta.focus(); document.execCommand("undo"); this.changed(); return;
    }
    if (pairs[k]) {
      const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
      this.insert(k[0] + sel + k[1], { cursorAt: 1 + sel.length });
      return;
    }
    this.insert(k);
  }

  accept(item) {
    const { before } = this.currentLine();
    const indent = /^ */.exec(before)[0];
    const { text, cursor } = expandSnippet(item.insert, indent);
    this.insert(text, { replaceBefore: this.prefix.length, cursorAt: cursor });
  }

  // ── suggestions ──
  refreshSuggestions() {
    cancelAnimationFrame(this._raf);
    this._raf = requestAnimationFrame(() => this._refresh());
  }

  _refresh() {
    const caret = this.ta.selectionStart;
    const { prefix, items } = completions(this.ta.value, caret, { given: this.given });
    this.prefix = prefix;
    this.items = items;
    this.chips.innerHTML = items
      .map(
        (it, i) =>
          `<button type="button" class="chip chip-${it.kind}" data-i="${i}" title="${escapeAttr(it.detail || "")}"><span>${escapeHtml(chipLabel(it, prefix))}</span>${it.detail ? `<small>${escapeHtml(it.detail)}</small>` : ""}</button>`
      )
      .join("");
    this.chips.scrollLeft = 0;
    const sig = signatureAt(this.ta.value, caret);
    if (sig) {
      this.sig.hidden = false;
      this.sig.innerHTML = `<code>${formatSig(sig)}</code><span>${escapeHtml(sig.doc)}</span>`;
    } else {
      this.sig.hidden = true;
    }
    this.toolbar.classList.toggle("has-chips", items.length > 0);
  }
}

function chipLabel(item, prefix) {
  return item.label;
}

function formatSig({ sig, argIndex }) {
  // Bold the argument the cursor is on, for the first form of the signature.
  const first = sig.split(" · ")[0];
  const open = first.indexOf("(");
  const close = first.lastIndexOf(")");
  if (open < 0 || close < 0) return escapeHtml(sig);
  const args = splitTop(first.slice(open + 1, close));
  const parts = args.map((a, i) => (i === argIndex || (a.trim().startsWith("*") && argIndex >= i) ? `<b>${escapeHtml(a.trim())}</b>` : escapeHtml(a.trim())));
  const rest = sig.slice(first.length);
  return `${escapeHtml(first.slice(0, open + 1))}${parts.join(", ")}${escapeHtml(first.slice(close))}${escapeHtml(rest)}`;
}

function splitTop(s) {
  const out = [];
  let depth = 0, cur = "", quote = null;
  for (const c of s) {
    if (quote) { cur += c; if (c === quote) quote = null; continue; }
    if (c === "'" || c === '"') quote = c;
    if ("([{".includes(c)) depth++;
    if (")]}".includes(c)) depth--;
    if (c === "," && depth === 0) { out.push(cur); cur = ""; } else cur += c;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

export function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function escapeAttr(s) {
  return escapeHtml(s).replace(/"/g, "&quot;");
}
