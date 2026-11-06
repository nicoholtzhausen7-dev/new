// End-to-end check in a real browser with real Python (Pyodide).
//
//   PYODIDE_DIR=/path/to/pyodide node tests/e2e.mjs [screenshot-dir]
//
// PYODIDE_DIR holds pyodide.js, pyodide.asm.js, pyodide.asm.wasm,
// python_stdlib.zip and pyodide-lock.json (version 0.26.4). Without it the
// page loads Pyodide from the CDN. With STDLIB_SCRIPT=1 the standard library
// is loaded from python_stdlib.js (base64) instead of the .zip, as on hosts
// that don't serve zip files.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PYODIDE_DIR = process.env.PYODIDE_DIR;
const SHOTS = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".wasm": "application/wasm", ".zip": "application/zip", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".png": "image/png" };

const server = createServer(async (req, res) => {
  try {
    let path = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (path === "/") path = "/index.html";
    let file;
    if (process.env.STDLIB_SCRIPT && path.endsWith(".zip")) throw new Error("zip blocked");
    if (PYODIDE_DIR && path.startsWith("/pyodide/")) file = join(PYODIDE_DIR, normalize(path.slice(9)));
    else file = join(ROOT, normalize(path));
    let body = await readFile(file);
    if (path === "/index.html" && PYODIDE_DIR) {
      body = Buffer.from(body.toString().replace(/pyodideBase: "[^"]+"/, 'pyodideBase: "pyodide/"' + (process.env.STDLIB_SCRIPT ? ', pyodideStdlibScript: "pyodide/python_stdlib.js"' : "")));
    }
    res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404).end("not found");
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/`;

let failures = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? "ok  " : "FAIL"} ${msg}`);
  if (!cond) failures++;
};

const browser = await chromium.launch();
const context = await browser.newContext({ ...devices["Pixel 7"] });
const page = await context.newPage();
await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && !/fonts|ERR_FAILED/.test(m.text()) && errors.push(m.text()));

try {
  await page.goto(url + "#learn");
  if (SHOTS) await page.screenshot({ path: join(SHOTS, "1-learn.png") });
  await page.waitForSelector('#engine[data-state="ready"]', { timeout: 90000 });
  ok(true, "Python engine starts");

  // Lesson 1, typed with a suggestion chip and the coding keys.
  await page.click("#continue");
  await page.waitForSelector("#view-code:not([hidden])");
  const ta = page.locator("#code");
  await ta.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("pr");
  await page.waitForSelector("#suggest-chips .chip");
  await page.waitForFunction(() => document.querySelector("#suggest-chips .chip span")?.textContent === "print", null, { timeout: 3000 }).catch(() => {});
  const firstChip = await page.textContent("#suggest-chips .chip span");
  ok(firstChip === "print", `typing pr suggests print (got ${firstChip})`);
  await page.click("#suggest-chips .chip");
  await page.waitForSelector("#suggest-sig:not([hidden])", { timeout: 3000 }).catch(() => {});
  ok(await page.isVisible("#suggest-sig"), "signature help appears inside print(");
  // Let the coding keys work before the overflow check below.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  ok(overflow <= 0, `page has no sideways scroll (${overflow}px)`);
  await page.click('#keys [data-key=\'""\']');
  await page.keyboard.type("Hello, world!");
  const code = await ta.inputValue();
  ok(code.endsWith('print("Hello, world!")'), `editor holds the typed code (${JSON.stringify(code.slice(-24))})`);
  await page.click("#test");
  await page.waitForSelector("#done-banner:not([hidden])", { timeout: 20000 });
  ok(true, "lesson 1 passes from typed code");

  // Live problems while typing.
  await page.evaluate(() => (window.__pocket.editor.value = "x = 1\nif x = 1:\n    print(x)"));
  await page.evaluate(() => window.__pocket.editor.onChange());
  await page.waitForSelector("#problems .p-error", { timeout: 10000 });
  ok((await page.textContent("#problems")).includes("=="), "live check explains = vs ==");

  // Auto-indent after a colon.
  await page.evaluate(() => (window.__pocket.editor.value = "for i in range(3):"));
  await ta.focus();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("print(i)");
  ok((await ta.inputValue()) === "for i in range(3):\n    print(i)", "Enter after a colon indents 4 spaces");

  // Every lesson's reference solution passes inside Pyodide.
  const lessons = await page.evaluate(() => window.__pocket.LESSONS.map((l) => ({ id: l.id, solution: l.solution })));
  for (const l of lessons) {
    await page.evaluate(({ id, solution }) => {
      window.__pocket.open("lesson", id);
      window.__pocket.editor.value = solution;
    }, l);
    await page.click("#test");
    await page.waitForFunction(() => !document.getElementById("run").disabled);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (wide > 0) ok(false, `lesson "${l.id}" makes the page ${wide}px too wide`);
    const banner = await page.isVisible("#done-banner");
    if (!banner) console.log(await page.textContent("#tests"));
    ok(banner, `lesson "${l.id}" solution passes in the browser`);
  }

  // Runtime error with a friendly explanation and line link.
  await page.evaluate(() => {
    window.__pocket.open("template", "blank");
    window.__pocket.editor.value = 'name = "Ada"\nprint(naem)';
  });
  await page.click("#run");
  await page.waitForSelector("#output .error");
  const errText = await page.textContent("#output .error");
  ok(errText.includes("NameError on line 2") && errText.includes("Did you mean name?"), "NameError is explained with a spelling fix");

  // input() via the Input box.
  await page.evaluate(() => window.__pocket.open("template", "guess"));
  await page.click("#run");
  await page.waitForFunction(() => document.getElementById("output").textContent.includes("finished"));
  ok((await page.textContent("#output")).includes("Correct in 3 tries!"), "input() reads answers from the Input box");

  // HMI: pump station runs live and responds to taps.
  await page.evaluate(() => window.__pocket.open("template", "station"));
  await page.click("#run");
  await page.waitForSelector("#panel-inline .w-tank");
  ok(await page.isVisible("#pane-panel"), "Panel tab opens after running HMI code");
  const before = await page.evaluate(() => document.querySelector("#panel-inline .w-trend .tr-line").getAttribute("d"));
  await page.waitForTimeout(1300);
  const after = await page.evaluate(() => document.querySelector("#panel-inline .w-trend .tr-line").getAttribute("d"));
  ok(before !== after, "timer updates the trend live");
  await page.goto(url + "#panel");
  await page.waitForSelector("#panel-full .w-switch-btn");
  // reload stops the program; run again from the panel screen
  await page.waitForSelector('#engine[data-state="ready"]', { timeout: 90000 });
  await page.click("#panel-run");
  await page.waitForSelector("#panel-full .w-switch-btn");
  if (SHOTS) {
    await page.waitForTimeout(1500);
    await page.screenshot({ path: join(SHOTS, "3-panel.png") });
  }
  await page.click("#panel-stop");
  const sw = page.locator("#panel-full .w-switch .w-switch-btn");
  const was = await sw.getAttribute("aria-checked");
  await sw.click();
  await page.waitForFunction((w) => document.querySelector("#panel-full .w-switch .w-switch-btn").getAttribute("aria-checked") !== w, was);
  ok(true, "tapping the pump switch toggles it through Python");

  // Runaway loop is stopped and the engine recovers.
  await page.evaluate(() => {
    window.__pocket.open("template", "blank", { go: false });
    window.__pocket.editor.value = "while True:\n    pass";
  });
  await page.goto(url + "#code");
  await page.waitForSelector('#engine[data-state="ready"]', { timeout: 90000 });
  await page.evaluate(() => (window.__pocket.editor.value = "n = 0\nwhile n >= 0:\n    n += 1"));
  await page.click("#run");
  await page.waitForSelector("#output .error", { timeout: 20000 });
  ok((await page.textContent("#output .error")).includes("more than 10 seconds"), "runaway loop is stopped after 10 s");
  await page.waitForSelector('#engine[data-state="ready"]', { timeout: 90000 });
  await page.evaluate(() => (window.__pocket.editor.value = "print(6 * 7)"));
  await page.click("#run");
  await page.waitForFunction(() => document.getElementById("output").textContent.includes("42"));
  ok(true, "engine recovers after a stop");

  if (SHOTS) {
    await page.evaluate(() => {
      window.__pocket.open("lesson", "if");
      window.__pocket.editor.value = "if temp > 30\n    status = \"hot\"\nprint(stauts)\n";
      window.__pocket.editor.onChange();
    });
    await page.waitForSelector("#problems .p-error");
    await page.locator("#code").focus();
    await page.evaluate(() => {
      const ta = document.getElementById("code");
      ta.setSelectionRange(ta.value.length, ta.value.length);
    });
    await page.keyboard.type("st");
    await page.waitForTimeout(300);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: join(SHOTS, "2-code.png"), fullPage: true });
  }

  const realErrors = errors.filter((e) => !/Failed to load resource/.test(e));
  ok(realErrors.length === 0, `no page errors${realErrors.length ? ": " + realErrors.join(" | ") : ""}`);
} catch (e) {
  failures++;
  console.log("FAIL", e.message);
  if (SHOTS) await page.screenshot({ path: join(SHOTS, "failure.png"), fullPage: true });
} finally {
  await browser.close();
  server.close();
}
console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
