// Suggestions while typing: completions and the signature of the call you are in.
// Pure functions so they can be tested without a browser.
//
// In an `insert` string, "|" marks where the cursor goes afterwards.
// A literal pipe is written as "\\|".

const KEYWORD_SNIPPETS = [
  { label: "if", insert: "if |:\n    ", detail: "run code only when true" },
  { label: "elif", insert: "elif |:\n    ", detail: "another condition" },
  { label: "else", insert: "else:\n    |", detail: "when nothing above matched" },
  { label: "for", insert: "for | in :\n    ", detail: "repeat for each item" },
  { label: "for i in range", insert: "for i in range(|):\n    ", detail: "repeat n times" },
  { label: "while", insert: "while |:\n    ", detail: "repeat while true" },
  { label: "def", insert: "def |():\n    ", detail: "define a function" },
  { label: "return", insert: "return |", detail: "send a result back" },
  { label: "try", insert: "try:\n    |\nexcept Exception as e:\n    print(e)", detail: "catch errors" },
  { label: "except", insert: "except |:\n    ", detail: "handle an error" },
  { label: "import", insert: "import |", detail: "use a module" },
  { label: "from", insert: "from | import ", detail: "import part of a module" },
  { label: "class", insert: "class |:\n    def __init__(self):\n        ", detail: "define a class" },
  { label: "global", insert: "global |", detail: "change an outer variable" },
  { label: "assert", insert: "assert |", detail: "check something is true" },
  { label: "break", insert: "break", detail: "leave the loop" },
  { label: "continue", insert: "continue", detail: "skip to next loop round" },
  { label: "pass", insert: "pass", detail: "do nothing" },
  { label: "lambda", insert: "lambda x: |", detail: "small function" },
  { label: "with", insert: "with | as f:\n    ", detail: "use a resource" },
  { label: "True", insert: "True", detail: "yes / on" },
  { label: "False", insert: "False", detail: "no / off" },
  { label: "None", insert: "None", detail: "no value" },
  { label: "and", insert: "and ", detail: "both true" },
  { label: "or", insert: "or ", detail: "either true" },
  { label: "not", insert: "not ", detail: "the opposite" },
  { label: "in", insert: "in ", detail: "is inside" },
  { label: "is", insert: "is ", detail: "same object" },
];

// name: [signature, short description]
export const BUILTINS = {
  print: ["print(*values, sep=' ', end='\\n')", "show values on the screen"],
  input: ["input(prompt='')", "read a line of text typed by the user"],
  len: ["len(obj)", "how many items"],
  range: ["range(stop) · range(start, stop, step=1)", "a run of numbers, stop not included"],
  int: ["int(x)", "make a whole number"],
  float: ["float(x)", "make a decimal number"],
  str: ["str(x)", "make text"],
  bool: ["bool(x)", "True or False"],
  list: ["list(iterable=())", "make a list"],
  dict: ["dict(**pairs)", "make a dictionary"],
  set: ["set(iterable=())", "unique items"],
  tuple: ["tuple(iterable=())", "fixed list"],
  sum: ["sum(numbers, start=0)", "add them up"],
  max: ["max(iterable) · max(a, b, ...)", "the largest"],
  min: ["min(iterable) · min(a, b, ...)", "the smallest"],
  abs: ["abs(x)", "distance from zero"],
  round: ["round(number, ndigits=0)", "round to some decimals"],
  sorted: ["sorted(iterable, key=None, reverse=False)", "a sorted copy"],
  reversed: ["reversed(seq)", "go backwards"],
  enumerate: ["enumerate(iterable, start=0)", "count while looping"],
  zip: ["zip(a, b, ...)", "walk lists side by side"],
  type: ["type(obj)", "what kind of value"],
  isinstance: ["isinstance(obj, kind)", "is it this type?"],
  any: ["any(iterable)", "is any item true?"],
  all: ["all(iterable)", "are all items true?"],
  map: ["map(function, iterable)", "apply to each item"],
  filter: ["filter(function, iterable)", "keep matching items"],
  open: ["open(file, mode='r')", "open a file"],
  help: ["help(obj)", "show documentation"],
  dir: ["dir(obj)", "list what an object has"],
  divmod: ["divmod(a, b)", "(a // b, a % b)"],
  pow: ["pow(base, exp)", "power"],
  chr: ["chr(i)", "number to character"],
  ord: ["ord(c)", "character to number"],
  hex: ["hex(x)", "hexadecimal text"],
  bin: ["bin(x)", "binary text"],
};

export const HMI_API = {
  title: ["hmi.title(text)", "set the panel heading", 'title("|")'],
  gauge: ["hmi.gauge(label, value, min=0, max=100, unit='', warn=None, alarm=None)", "dial gauge", 'gauge("|", 0, min=0, max=100, unit="")'],
  tank: ["hmi.tank(label, value, min=0, max=100, unit='%')", "level display", 'tank("|", 0)'],
  trend: ["hmi.trend(label, value, min=0, max=100, points=40)", "line chart; each call adds a point", 'trend("|", 0, min=0, max=100)'],
  indicator: ["hmi.indicator(label, on, color='green')", "status lamp: green, amber, red", 'indicator("|", True)'],
  text: ["hmi.text(label, value)", "labelled readout", 'text("|", "")'],
  button: ["hmi.button(label, on_press)", "push button that calls a function", 'button("|", )'],
  switch: ["hmi.switch(label, on=False, on_toggle=None)", "on/off switch", 'switch("|", False, )'],
  slider: ["hmi.slider(label, value, min=0, max=100, on_change=None, step=1)", "pick a number", 'slider("|", 50, min=0, max=100, on_change=)'],
  every: ["hmi.every(seconds, function)", "call a function repeatedly", "every(|1, )"],
  value: ["hmi.value(label)", "current value of a widget", 'value("|")'],
  clear: ["hmi.clear()", "remove all widgets and timers", "clear()|"],
};

const STR_METHODS = {
  upper: ["upper()", "CAPITALS"], lower: ["lower()", "small letters"], title: ["title()", "Capitalise Each Word"],
  capitalize: ["capitalize()", "First letter only"], strip: ["strip()", "trim spaces"], split: ["split(sep=None)", "break into a list"],
  join: ["join(iterable)", "glue a list together"], replace: ["replace(old, new)", "swap text"], startswith: ["startswith(prefix)", "begins with?"],
  endswith: ["endswith(suffix)", "ends with?"], find: ["find(sub)", "position or -1"], count: ["count(sub)", "how many times"],
  isdigit: ["isdigit()", "only digits?"], format: ["format(*args)", "fill in {}"], zfill: ["zfill(width)", "pad with zeros"],
};
const LIST_METHODS = {
  append: ["append(item)", "add to the end"], insert: ["insert(index, item)", "add at a position"], pop: ["pop(index=-1)", "remove and return"],
  remove: ["remove(item)", "remove first match"], sort: ["sort(key=None, reverse=False)", "sort in place"], reverse: ["reverse()", "flip order"],
  index: ["index(item)", "position of item"], count: ["count(item)", "how many times"], extend: ["extend(iterable)", "add many"],
  clear: ["clear()", "remove everything"], copy: ["copy()", "shallow copy"],
};
const DICT_METHODS = {
  get: ["get(key, default=None)", "value or default"], keys: ["keys()", "all keys"], values: ["values()", "all values"],
  items: ["items()", "(key, value) pairs"], update: ["update(other)", "merge in"], pop: ["pop(key, default)", "remove and return"],
  setdefault: ["setdefault(key, default)", "get or create"], clear: ["clear()", "remove everything"], copy: ["copy()", "shallow copy"],
};
const MODULES = {
  random: { randint: ["randint(a, b)", "whole number a..b"], random: ["random()", "0.0 to 1.0"], choice: ["choice(seq)", "pick one"], uniform: ["uniform(a, b)", "decimal a..b"], shuffle: ["shuffle(list)", "mix up in place"] },
  math: { sqrt: ["sqrt(x)", "square root"], pi: ["pi", "3.14159…"], floor: ["floor(x)", "round down"], ceil: ["ceil(x)", "round up"], sin: ["sin(x)", "sine (radians)"], cos: ["cos(x)", "cosine (radians)"], log10: ["log10(x)", "base-10 log"] },
  time: { time: ["time()", "seconds since 1970"], sleep: ["sleep(seconds)", "wait (blocks the program)"] },
};

const PY_KEYWORDS = new Set(["False", "None", "True", "and", "as", "assert", "async", "await", "break", "class", "continue", "def", "del", "elif", "else", "except", "finally", "for", "from", "global", "if", "import", "in", "is", "lambda", "nonlocal", "not", "or", "pass", "raise", "return", "try", "while", "with", "yield"]);

function methodItems(table, prefix, kind) {
  return Object.entries(table)
    .filter(([name]) => name.startsWith(prefix))
    .map(([name, [sig, doc]]) => {
      const paren = sig.indexOf("(");
      const hasArgs = paren >= 0 && sig[paren + 1] !== ")";
      const insert = paren < 0 ? name + "|" : hasArgs ? `${name}(|)` : `${name}()|`;
      return { label: name, insert, detail: doc, sig, kind };
    });
}

// Names the user has created in their code, with a rough guess of their type.
export function userNames(code) {
  const names = new Map();
  const add = (n, kind) => {
    if (!n || PY_KEYWORDS.has(n) || names.has(n)) return;
    names.set(n, kind);
  };
  for (const m of code.matchAll(/^\s*def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/gm)) {
    add(m[1], "function");
    for (const a of m[2].split(",")) add(a.split("=")[0].replace(/\*/g, "").trim(), "variable");
  }
  for (const m of code.matchAll(/^\s*class\s+([A-Za-z_]\w*)/gm)) add(m[1], "class");
  for (const m of code.matchAll(/^\s*([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*)\s*(?:[+\-*/%]?=)(?!=)\s*(.?)/gm)) {
    const first = m[2];
    const guess = first === '"' || first === "'" || first === "f" ? "str" : first === "[" ? "list" : first === "{" ? "dict" : "variable";
    for (const n of m[1].split(",")) add(n.trim(), guess);
  }
  for (const m of code.matchAll(/^\s*for\s+([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*)\s+in\b/gm)) {
    for (const n of m[1].split(",")) add(n.trim(), "variable");
  }
  for (const m of code.matchAll(/^\s*import\s+([A-Za-z_]\w*)/gm)) add(m[1], "module");
  return names;
}

function inStringOrComment(lineBefore) {
  let quote = null;
  for (let i = 0; i < lineBefore.length; i++) {
    const c = lineBefore[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "#") return "comment";
  }
  return quote ? "string" : null;
}

/**
 * @returns {{prefix: string, items: Array<{label, insert, detail, kind, sig?}>}}
 */
export function completions(code, caret, { given = [] } = {}) {
  const before = code.slice(0, caret);
  const lineStart = before.lastIndexOf("\n") + 1;
  const lineBefore = before.slice(lineStart);
  if (inStringOrComment(lineBefore)) return { prefix: "", items: [] };

  const names = userNames(code);
  for (const g of given) if (!names.has(g)) names.set(g, "given");

  // Attribute access: something.prefix
  const dot = /([A-Za-z_]\w*|["'\])}])\.(\w*)$/.exec(lineBefore);
  if (dot) {
    const [, obj, prefix] = dot;
    let items = [];
    if (obj === "hmi") {
      items = Object.entries(HMI_API)
        .filter(([n]) => n.startsWith(prefix))
        .map(([n, [sig, doc, ins]]) => ({ label: n, insert: ins, detail: doc, sig, kind: "hmi" }));
    } else if (MODULES[obj]) items = methodItems(MODULES[obj], prefix, "module");
    else {
      const kind = obj === '"' || obj === "'" ? "str" : obj === "]" ? "list" : obj === "}" ? "dict" : names.get(obj);
      if (kind === "str") items = methodItems(STR_METHODS, prefix, "method");
      else if (kind === "list") items = methodItems(LIST_METHODS, prefix, "method");
      else if (kind === "dict") items = methodItems(DICT_METHODS, prefix, "method");
      else {
        // Unknown type: offer the most common methods of all three.
        const seen = new Set();
        items = [...methodItems(STR_METHODS, prefix, "method"), ...methodItems(LIST_METHODS, prefix, "method"), ...methodItems(DICT_METHODS, prefix, "method")]
          .filter((i) => (seen.has(i.label) ? false : seen.add(i.label)));
        if (!prefix) items = items.slice(0, 10);
      }
    }
    return { prefix, items: items.slice(0, 14) };
  }

  const wordMatch = /[A-Za-z_]\w*$/.exec(lineBefore);
  const prefix = wordMatch ? wordMatch[0] : "";
  const atLineStart = lineBefore.slice(0, lineBefore.length - prefix.length).trim() === "";

  if (!prefix) {
    // Nothing typed yet: offer good next steps for an empty line.
    if (!atLineStart) return { prefix, items: [] };
    const items = [];
    items.push({ label: "print()", insert: "print(|)", detail: BUILTINS.print[1], sig: BUILTINS.print[0], kind: "builtin" });
    for (const k of ["if", "for", "while", "def"]) items.push({ ...KEYWORD_SNIPPETS.find((s) => s.label === k), kind: "keyword" });
    if (/^\s+/.test(lineBefore)) items.push({ ...KEYWORD_SNIPPETS.find((s) => s.label === "return"), kind: "keyword" });
    if (/\bhmi\b/.test(code)) items.push({ label: "hmi.", insert: "hmi.|", detail: "operator panel", kind: "hmi" });
    return { prefix, items };
  }

  const lower = prefix.toLowerCase();
  const scored = [];
  const push = (item, base) => {
    const l = item.label;
    let score;
    if (l === prefix) score = base - 5;
    else if (l.startsWith(prefix)) score = base;
    else if (l.toLowerCase().startsWith(lower)) score = base + 3;
    else return;
    scored.push({ ...item, score: score + l.length * 0.05 });
  };

  for (const [n, kind] of names) {
    if (n === prefix) continue; // already typed in full
    const insert = kind === "function" ? `${n}(|)` : n;
    push({ label: n, insert, detail: kind === "given" ? "given to you" : kind === "function" ? "your function" : kind === "module" ? "module" : "your variable", kind: "user" }, 0);
  }
  for (const s of KEYWORD_SNIPPETS) {
    if (!atLineStart && /\n/.test(s.insert)) continue; // block snippets only at line start
    push({ ...s, kind: "keyword" }, 2);
  }
  for (const [n, [sig, doc]] of Object.entries(BUILTINS)) {
    push({ label: n, insert: `${n}(|)`, detail: doc, sig, kind: "builtin" }, 1);
  }
  if ("hmi".startsWith(prefix)) push({ label: "hmi", insert: "hmi.|", detail: "operator panel", kind: "hmi" }, 1);
  for (const m of Object.keys(MODULES)) {
    if (atLineStart && m.startsWith(prefix)) push({ label: `import ${m}`, insert: `import ${m}\n|`, detail: "module", kind: "module" }, 4);
  }

  scored.sort((a, b) => a.score - b.score);
  const seen = new Set();
  const items = scored.filter((i) => (seen.has(i.label) ? false : seen.add(i.label))).slice(0, 12);
  return { prefix, items };
}

/** Signature help for the innermost call the cursor is inside. */
export function signatureAt(code, caret) {
  const before = code.slice(Math.max(0, caret - 400), caret);
  let depth = 0;
  for (let i = before.length - 1; i >= 0; i--) {
    const c = before[i];
    if (c === "\n" && depth === 0 && !/[(,]\s*$/.test(before.slice(0, i))) return null;
    if (c === ")") depth++;
    else if (c === "(") {
      if (depth === 0) {
        const m = /([A-Za-z_][\w.]*)\s*$/.exec(before.slice(0, i));
        if (!m) return null;
        const full = m[1];
        const parts = full.split(".");
        const name = parts[parts.length - 1];
        const argIndex = countArgs(before.slice(i + 1));
        if (parts[0] === "hmi" && HMI_API[name]) return { name: full, sig: HMI_API[name][0], doc: HMI_API[name][1], argIndex };
        if (parts.length === 1 && BUILTINS[name]) return { name, sig: BUILTINS[name][0], doc: BUILTINS[name][1], argIndex };
        if (parts.length === 2 && MODULES[parts[0]]?.[name]) {
          const [sig, doc] = MODULES[parts[0]][name];
          return { name: full, sig: `${parts[0]}.${sig}`, doc, argIndex };
        }
        if (parts.length > 1) {
          for (const table of [STR_METHODS, LIST_METHODS, DICT_METHODS]) {
            if (table[name]) return { name: full, sig: `.${table[name][0]}`, doc: table[name][1], argIndex };
          }
        }
        const def = new RegExp(`^\\s*def\\s+${name}\\s*\\(([^)]*)\\)`, "m").exec(code);
        if (def) return { name, sig: `${name}(${def[1]})`, doc: "your function", argIndex };
        return null;
      }
      depth--;
    }
  }
  return null;
}

function countArgs(s) {
  let depth = 0, n = 0, quote = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) { if (c === "\\") i++; else if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'") quote = c;
    else if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) depth--;
    else if (c === "," && depth === 0) n++;
  }
  return n;
}

/** Turn an insert template into {text, cursor} applying the line's indentation. */
export function expandSnippet(insert, indent) {
  let text = "";
  let cursor = -1;
  for (let i = 0; i < insert.length; i++) {
    const c = insert[i];
    if (c === "\\" && insert[i + 1] === "|") { text += "|"; i++; continue; }
    if (c === "|" && cursor < 0) { cursor = text.length; continue; }
    text += c;
    if (c === "\n") text += indent;
  }
  if (cursor < 0) cursor = text.length;
  return { text, cursor };
}
