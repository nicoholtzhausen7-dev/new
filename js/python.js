// Talks to the Python worker. Restarts it when a program runs too long.

const RUN_TIMEOUT_MS = 10000;
const EVENT_TIMEOUT_MS = 4000;

export class Python {
  constructor({ base, stdlibScript, onStatus, onStream }) {
    this.base = base;
    this.stdlibScript = stdlibScript;
    this.onStatus = onStatus || (() => {});
    this.onStream = onStream || (() => {});
    this.seq = 0;
    this.pending = new Map();
    this.ready = false;
    this.start();
  }

  start() {
    this.ready = false;
    this.onStatus("loading");
    this.worker = new Worker(new URL("./worker.js", import.meta.url));
    this.readyPromise = new Promise((resolve, reject) => {
      this._resolveReady = resolve;
      this._rejectReady = reject;
    });
    this.worker.onmessage = (e) => this.handle(e.data);
    this.worker.onerror = (e) => {
      const message = e.message || "The Python engine could not start.";
      this.onStatus("error", message);
      this._rejectReady(new Error(message));
      for (const [, p] of this.pending) p.reject(new Error(message));
      this.pending.clear();
    };
    this.worker.postMessage({ type: "init", base: this.base, stdlibScript: this.stdlibScript });
  }

  handle(msg) {
    if (msg.type === "ready") {
      this.ready = true;
      this.version = msg.version;
      this.onStatus("ready", msg.version);
      this._resolveReady();
      return;
    }
    if (msg.type === "stdout" || msg.type === "stderr") {
      this.onStream(msg.type, msg.text);
      return;
    }
    const p = this.pending.get(msg.id);
    if (!p) {
      if (msg.type === "fatal") this.onStatus("error", msg.message);
      return;
    }
    clearTimeout(p.timer);
    this.pending.delete(msg.id);
    if (msg.type === "fatal") p.reject(new Error(msg.message));
    else p.resolve(msg);
  }

  request(payload, timeoutMs) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = timeoutMs
        ? setTimeout(() => {
            this.pending.delete(id);
            this.restart();
            const err = new Error("timeout");
            err.timeout = true;
            reject(err);
          }, timeoutMs + (this.ready ? 0 : 60000))
        : null;
      this.pending.set(id, { resolve, reject, timer });
      this.worker.postMessage({ ...payload, id });
    });
  }

  restart() {
    this.worker.terminate();
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      const err = new Error("stopped");
      err.stopped = true;
      p.reject(err);
    }
    this.pending.clear();
    this.start();
  }

  run(code, { setup = "", stdin = "", tests = null } = {}) {
    return this.request({ type: "run", code, setup, stdin, tests }, RUN_TIMEOUT_MS);
  }

  check(code, setup = "") {
    // No timeout: a check can wait behind a running program.
    return this.request({ type: "check", code, setup }, 0);
  }

  event(label, value) {
    return this.request({ type: "event", label, value }, EVENT_TIMEOUT_MS);
  }

  tick(timer) {
    return this.request({ type: "tick", timer }, EVENT_TIMEOUT_MS);
  }
}
