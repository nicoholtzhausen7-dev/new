// Runs Python (Pyodide) off the main thread so the UI never freezes.
// The page can terminate this worker to stop a runaway loop.
/* global loadPyodide */

let py = null;
let api = null;

self.emit_out = (kind, text) => self.postMessage({ type: kind, text });

async function boot(base, stdlibScript) {
  importScripts(base + "pyodide.js");
  importScripts(new URL("runtime.py.js", self.location.href).href);
  const options = { indexURL: base };
  if (stdlibScript) {
    // Hosts that can't serve .zip files ship the standard library as base64 in a script.
    importScripts(stdlibScript);
    const bytes = Uint8Array.from(atob(self.POCKET_STDLIB_B64), (c) => c.charCodeAt(0));
    options.stdLibURL = URL.createObjectURL(new Blob([bytes], { type: "application/zip" }));
  }
  py = await loadPyodide(options);
  py.runPython(self.POCKET_RUNTIME);
  const g = py.globals;
  api = {
    run: g.get("run"),
    check: g.get("check"),
    event: g.get("event"),
    tick: g.get("tick"),
  };
  self.postMessage({ type: "ready", version: py.version });
}

let booting = null;

self.onmessage = async (e) => {
  const msg = e.data;
  try {
    if (msg.type === "init") {
      booting = boot(msg.base, msg.stdlibScript);
      await booting;
      return;
    }
    if (booting) await booting;
    let raw;
    switch (msg.type) {
      case "run":
        raw = api.run(msg.code, msg.setup || "", msg.stdin || "", JSON.stringify(msg.tests ?? null));
        self.postMessage({ type: "done", id: msg.id, ...JSON.parse(raw) });
        break;
      case "check":
        raw = api.check(msg.code, msg.setup || "");
        self.postMessage({ type: "check", id: msg.id, problems: JSON.parse(raw) });
        break;
      case "event":
        raw = api.event(msg.label, JSON.stringify(msg.value ?? null));
        self.postMessage({ type: "hmi", id: msg.id, ...JSON.parse(raw) });
        break;
      case "tick":
        raw = api.tick(msg.timer);
        self.postMessage({ type: "hmi", id: msg.id, ...JSON.parse(raw) });
        break;
    }
  } catch (err) {
    self.postMessage({ type: "fatal", id: msg.id, message: String(err && err.message || err) });
  }
};
