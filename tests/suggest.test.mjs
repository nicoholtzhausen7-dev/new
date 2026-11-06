// Run: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { completions, signatureAt, expandSnippet, userNames } from "../js/suggest.js";

const at = (code) => {
  const caret = code.indexOf("¦");
  return [code.replace("¦", ""), caret];
};
const labels = (code, opts) => completions(...at(code), opts).items.map((i) => i.label);

test("prefix completes builtins", () => {
  assert.equal(labels("pr¦")[0], "print");
});

test("user variables are suggested and ranked first", () => {
  const l = labels("temperature = 4\nte¦");
  assert.equal(l[0], "temperature");
});

test("given names from lesson setup are suggested", () => {
  assert.ok(labels("te¦", { given: ["temp"] }).includes("temp"));
});

test("hmi. lists the panel API", () => {
  const l = labels("hmi.¦");
  for (const n of ["gauge", "button", "tank", "every"]) assert.ok(l.includes(n), n);
});

test("string methods for string variables", () => {
  const l = labels('name = "ada"\nname.ti¦');
  assert.deepEqual(l, ["title"]);
});

test("list methods for list variables", () => {
  assert.ok(labels("xs = [1]\nxs.ap¦").includes("append"));
});

test("dict methods for dict variables", () => {
  assert.ok(labels("d = {}\nd.g¦").includes("get"));
});

test("module members after import", () => {
  assert.ok(labels("import random\nrandom.ra¦").includes("randint"));
});

test("no suggestions inside strings or comments", () => {
  assert.deepEqual(labels('print("pr¦'), []);
  assert.deepEqual(labels("# pr¦"), []);
});

test("block snippets only at line start", () => {
  assert.ok(labels("fo¦").includes("for"));
  assert.ok(!labels("x = fo¦").includes("for"));
});

test("empty line offers starters", () => {
  assert.ok(labels("¦").includes("print()"));
});

test("signature of the call you're in, with the current argument", () => {
  const s = signatureAt(...at('hmi.gauge("P", 3, ¦'));
  assert.equal(s.name, "hmi.gauge");
  assert.equal(s.argIndex, 2);
  assert.equal(signatureAt(...at("range(¦")).name, "range");
  assert.equal(signatureAt(...at("print(len(x), ¦")).name, "print");
  assert.equal(signatureAt(...at("print(len(¦")).name, "len");
  assert.equal(signatureAt(...at("x = 1¦")), null);
});

test("signature for the user's own functions", () => {
  const s = signatureAt(...at("def area(w, h):\n    return w*h\narea(¦"));
  assert.equal(s.sig, "area(w, h)");
});

test("snippet expansion places the cursor and indents", () => {
  assert.deepEqual(expandSnippet("if |:\n    ", "    "), { text: "if :\n        ", cursor: 3 });
  assert.deepEqual(expandSnippet("print(|)", ""), { text: "print()", cursor: 6 });
  assert.deepEqual(expandSnippet("a \\| b", ""), { text: "a | b", cursor: 5 });
});

test("userNames finds functions, params, loop vars and imports", () => {
  const n = userNames("import math\ndef f(a, b=2):\n    pass\nfor i, x in []:\n    pass\ns = 'x'\n");
  assert.equal(n.get("f"), "function");
  assert.equal(n.get("s"), "str");
  for (const k of ["a", "b", "i", "x", "math"]) assert.ok(n.has(k), k);
});
