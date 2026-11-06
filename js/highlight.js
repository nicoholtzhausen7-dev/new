// Tiny Python syntax highlighter that returns HTML.

const KEYWORDS = new Set("False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case".split(" "));
const BUILTINS = new Set("print input len range int float str bool list dict set tuple sum max min abs round sorted reversed enumerate zip type isinstance any all map filter open help dir divmod pow chr ord hex bin super object Exception ValueError TypeError ZeroDivisionError KeyError IndexError NameError AssertionError".split(" "));

const TOKEN = new RegExp(
  [
    String.raw`(?<comment>#[^\n]*)`,
    String.raw`(?<string>[rRbBfFuU]{0,2}(?:"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|"(?:[^"\\\n]|\\.)*(?:"|$)|'(?:[^'\\\n]|\\.)*(?:'|$)))`,
    String.raw`(?<number>\b(?:0[xXoObB][\da-fA-F_]+|\d[\d_]*\.?\d*(?:[eE][+-]?\d+)?|\.\d+)\b)`,
    String.raw`(?<deco>@[A-Za-z_][\w.]*)`,
    String.raw`(?<word>[A-Za-z_]\w*)`,
  ].join("|"),
  "gm"
);

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function highlight(code) {
  let out = "";
  let last = 0;
  let prevWord = "";
  for (const m of code.matchAll(TOKEN)) {
    out += esc(code.slice(last, m.index));
    const text = m[0];
    const g = m.groups;
    let cls = null;
    if (g.comment) cls = "c";
    else if (g.string) cls = "s";
    else if (g.number) cls = "n";
    else if (g.deco) cls = "d";
    else if (g.word) {
      if (KEYWORDS.has(text)) cls = "k";
      else if (prevWord === "def" || prevWord === "class") cls = "f";
      else if (BUILTINS.has(text)) cls = "b";
      else if (text === "hmi") cls = "h";
      else if (text === "self") cls = "b";
      prevWord = text;
    }
    out += cls ? `<span class="t-${cls}">${esc(text)}</span>` : esc(text);
    last = m.index + text.length;
  }
  out += esc(code.slice(last));
  return out;
}
