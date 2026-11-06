// Python side of Pocket Python. Loaded by worker.js and executed once in Pyodide.
// Kept as a JS string so it can be published as a plain script file.
self.POCKET_RUNTIME = String.raw`
import ast, builtins, difflib, inspect, io, json, keyword, sys, traceback
from js import emit_out


# ─────────────────────────── hmi module ───────────────────────────
class HMI:
    """Draws an operator panel on the phone. Widgets are keyed by label:
    calling a widget again with the same label updates it."""

    def __init__(self):
        self._reset()

    def _reset(self):
        self._widgets = {}
        self._order = []
        self._handlers = {}
        self._timers = {}
        self._next_timer = 1
        self._title = ""

    # ── helpers ──
    def _put(self, label, kind, **fields):
        label = str(label)
        w = self._widgets.get(label)
        if w is None:
            w = {"label": label}
            self._widgets[label] = w
            self._order.append(label)
        w["kind"] = kind
        w.update(fields)
        return w

    @staticmethod
    def _num(value, name):
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            raise TypeError(f"{name} must be a number, got {type(value).__name__}: {value!r}")
        return value

    def _snapshot(self):
        items = []
        for label in self._order:
            w = dict(self._widgets[label])
            if "history" in w:
                w["history"] = list(w["history"])
            items.append(w)
        timers = [{"id": t, "interval": s} for t, (s, _fn) in self._timers.items()]
        return {"title": self._title, "widgets": items, "timers": timers}

    @staticmethod
    def _call(fn, *args):
        if fn is None:
            return
        try:
            n = len(inspect.signature(fn).parameters)
        except (TypeError, ValueError):
            n = len(args)
        fn(*args[:n])

    # ── public API ──
    def title(self, text):
        """Set the panel heading."""
        self._title = str(text)

    def gauge(self, label, value, min=0, max=100, unit="", warn=None, alarm=None):
        """Dial gauge. warn/alarm: values at or above which it turns amber/red."""
        self._num(value, "value")
        self._put(label, "gauge", value=value, min=min, max=max, unit=str(unit), warn=warn, alarm=alarm)

    def tank(self, label, value, min=0, max=100, unit="%"):
        """Vertical level display, like a tank or silo."""
        self._num(value, "value")
        self._put(label, "tank", value=value, min=min, max=max, unit=str(unit))

    def trend(self, label, value, min=0, max=100, points=40):
        """Line chart of recent values. Each call adds one point."""
        self._num(value, "value")
        w = self._widgets.get(str(label))
        history = list(w.get("history", [])) if w and w.get("kind") == "trend" else []
        history.append(float(value))
        history = history[-int(points):]
        self._put(label, "trend", value=value, min=min, max=max, history=history)

    def indicator(self, label, on, color="green"):
        """Status lamp. color: "green", "amber" or "red"."""
        if color not in ("green", "amber", "red", "blue"):
            raise ValueError('color must be "green", "amber", "red" or "blue"')
        self._put(label, "indicator", value=bool(on), color=color)

    def text(self, label, value):
        """A labelled readout."""
        self._put(label, "text", value=str(value))

    def button(self, label, on_press=None):
        """Push button. on_press() runs when it is tapped."""
        self._put(label, "button", value=None)
        self._handlers[str(label)] = on_press

    def switch(self, label, on=False, on_toggle=None):
        """On/off switch. on_toggle(on) runs when it is flipped."""
        self._put(label, "switch", value=bool(on))
        if on_toggle is not None or str(label) not in self._handlers:
            self._handlers[str(label)] = on_toggle

    def slider(self, label, value, min=0, max=100, on_change=None, step=1):
        """Slider for choosing a number. on_change(value) runs when moved."""
        self._num(value, "value")
        self._put(label, "slider", value=value, min=min, max=max, step=step)
        if on_change is not None or str(label) not in self._handlers:
            self._handlers[str(label)] = on_change

    def every(self, seconds, fn):
        """Call fn() every few seconds (minimum 0.2) while the panel runs."""
        self._num(seconds, "seconds")
        if not callable(fn):
            raise TypeError("every() needs a function, e.g. hmi.every(1, scan)")
        tid = self._next_timer
        self._next_timer += 1
        self._timers[tid] = (max(0.2, float(seconds)), fn)
        return tid

    def value(self, label):
        """Current value of a widget."""
        return self._widgets[str(label)]["value"]

    def clear(self):
        """Remove every widget and timer."""
        self._reset()

    # ── used by the app and by tests ──
    def _press(self, label, value=None):
        label = str(label)
        if label not in self._widgets:
            raise KeyError(f"There is no widget called {label!r}")
        w = self._widgets[label]
        fn = self._handlers.get(label)
        if w["kind"] == "button":
            self._call(fn)
        elif w["kind"] == "switch":
            new = (not w["value"]) if value is None else bool(value)
            w["value"] = new
            self._call(fn, new)
        elif w["kind"] == "slider":
            new = w["value"] if value is None else value
            if isinstance(new, float) and new.is_integer() and isinstance(w.get("step", 1), int):
                new = int(new)
            w["value"] = new
            self._call(fn, new)
        return None

    def _tick(self, times=1, timer=None):
        for _ in range(int(times)):
            for tid, (_s, fn) in list(self._timers.items()):
                if timer is None or tid == timer:
                    fn()
        return None


hmi = HMI()
sys.modules["hmi"] = hmi


# ─────────────────────────── output capture ───────────────────────────
class Out(io.TextIOBase):
    def __init__(self, kind, quiet=False):
        self.kind = kind
        self.quiet = quiet
        self.buf = []

    def write(self, s):
        s = str(s)
        self.buf.append(s)
        if not self.quiet and s:
            emit_out(self.kind, s)
        return len(s)

    def text(self):
        return "".join(self.buf)


class NeedInput(EOFError):
    pass


def make_input(lines, out):
    queue = list(lines)

    def _input(prompt=""):
        out.write(str(prompt))
        if not queue:
            raise NeedInput("input() was called but there is no more input. "
                            "Add a line to the Input box for each answer.")
        value = queue.pop(0)
        out.write(value + "\n")
        return value
    return _input


# ─────────────────────────── friendly errors ───────────────────────────
FRIENDLY = {
    "NameError": "Python doesn't know this name. Check the spelling, and that you created the variable before using it.",
    "TypeError": "A value is the wrong type for this operation, for example adding text to a number. Use str() or int() to convert.",
    "ValueError": "The type is right but the value isn't, for example int(\"abc\").",
    "ZeroDivisionError": "You divided by zero. Check the number after / or %.",
    "IndexError": "You asked for a position the list doesn't have. Lists start at 0, so the last item is len(x) - 1.",
    "KeyError": "That key isn't in the dictionary. Use .get(key, default) or check with 'in' first.",
    "AttributeError": "This value doesn't have that method or property. Type the name and a dot to see what's available.",
    "IndentationError": "The spaces at the start of a line are off. Blocks after a colon need 4 more spaces; lines in the same block must line up.",
    "TabError": "Tabs and spaces are mixed. Use 4 spaces for each level.",
    "SyntaxError": "Python can't read this line. Look for a missing colon, bracket or quote.",
    "AssertionError": "An assert check failed: the condition after assert was False.",
    "RecursionError": "A function kept calling itself without stopping.",
    "UnboundLocalError": "You changed a variable inside a function. To change the outer one, add  global name  at the top of the function.",
    "NeedInput": "Your program wanted more input than you gave it.",
    "ModuleNotFoundError": "That module isn't available here. The standard library and hmi are.",
}


def describe_syntax(e):
    msg = e.msg or "invalid syntax"
    tips = []
    low = msg.lower()
    if "expected ':'" in low:
        tips.append("Add a colon : at the end of this line.")
    if "maybe you meant '==' " in low or "maybe you meant '=='" in low:
        tips.append("To compare values use ==. A single = stores a value.")
    if "was never closed" in low:
        tips.append("A bracket or quote is opened but not closed.")
    if "unterminated string" in low:
        tips.append("A string is missing its closing quote.")
    if "missing parentheses in call to 'print'" in low:
        tips.append("In Python 3, print needs brackets: print(\"...\")")
    if "expected an indented block" in low:
        tips.append("After a line ending in : the next line must be indented by 4 spaces.")
    if "unindent does not match" in low or "unexpected indent" in low:
        tips.append("Line up this line with the other lines in its block.")
    if "invalid decimal literal" in low or "leading zeros" in low:
        tips.append("Names can't start with a digit, and numbers can't have leading zeros.")
    return msg, " ".join(tips)


def error_info(exc, filename="main.py", line_offset=0):
    kind = type(exc).__name__
    line = None
    if isinstance(exc, SyntaxError) and exc.filename == filename:
        line = exc.lineno
        msg, tip = describe_syntax(exc)
    else:
        msg = str(exc)
        tip = ""
        for fr in traceback.extract_tb(exc.__traceback__):
            if fr.filename == filename:
                line = fr.lineno
        if kind == "NameError":
            name = getattr(exc, "name", None)
            if name:
                close = difflib.get_close_matches(name, list(_known_names()), n=1, cutoff=0.7)
                if close:
                    tip = f"Did you mean {close[0]}?"
    if line is not None:
        line -= line_offset
    friendly = FRIENDLY.get(kind, "")
    return {"type": kind, "message": msg, "line": line, "friendly": friendly, "tip": tip}


_last_ns = {}


def _known_names():
    names = set(dir(builtins)) | set(keyword.kwlist)
    names |= {k for k in _last_ns if not k.startswith("__")}
    return names


# ─────────────────────────── running code ───────────────────────────
def _exec_user(code, setup, ns, stdin_lines, out, panel=None):
    panel = panel or hmi
    ns.setdefault("__name__", "__main__")
    ns["hmi"] = panel
    ns["input"] = make_input(stdin_lines, out)
    previous = sys.modules.get("hmi")
    sys.modules["hmi"] = panel
    try:
        if setup:
            exec(compile(setup, "setup.py", "exec"), ns)
        exec(compile(code, "main.py", "exec"), ns)
    finally:
        sys.modules["hmi"] = previous


def run(code, setup="", stdin="", tests_json="null"):
    global _last_ns
    hmi._reset()
    out = Out("stdout")
    err = Out("stderr")
    old = sys.stdout, sys.stderr
    sys.stdout, sys.stderr = out, err
    ns = {}
    _last_ns = ns
    lines = stdin.split("\n")
    if lines and lines[-1] == "":
        lines.pop()
    error = None
    try:
        _exec_user(code, setup, ns, lines, out)
    except SystemExit:
        pass
    except BaseException as e:
        error = error_info(e)
    finally:
        sys.stdout, sys.stderr = old

    result = {"ok": error is None, "error": error, "hmi": hmi._snapshot()}
    tests = json.loads(tests_json)
    if tests is not None:
        result["tests"] = run_tests(tests, code, setup, ns, out.text(), error)
    return json.dumps(result, default=str)


def run_tests(tests, code, setup, ns, output, error):
    results = []
    if error is not None:
        where = f" on line {error['line']}" if error.get("line") else ""
        return [{"name": "Your code runs without errors", "passed": False,
                 "message": f"{error['type']}{where}: {error['message']}"}]

    def _run_with(**values):
        fresh = dict(values)
        quiet = Out("stdout", quiet=True)
        o = sys.stdout
        sys.stdout = quiet
        try:
            _exec_user(code, "", fresh, [], quiet, panel=HMI())
        finally:
            sys.stdout = o
        return fresh

    # Tests share the learner's namespace so that functions using  global
    # see the same variables the checks read.
    env = ns
    env.update({"_output": output, "_source": code, "_run_with": _run_with, "hmi": hmi})

    # Learner-written test_ functions run first, pytest style.
    for name, fn in list(ns.items()):
        if name.startswith("test_") and callable(fn):
            try:
                quiet = Out("stdout", quiet=True)
                o = sys.stdout
                sys.stdout = quiet
                try:
                    fn()
                finally:
                    sys.stdout = o
                results.append({"name": f"Your {name}() passes", "passed": True, "message": ""})
            except BaseException as e:
                info = error_info(e)
                where = f" (line {info['line']})" if info.get("line") else ""
                results.append({"name": f"Your {name}() passes", "passed": False,
                                "message": f"{info['type']}{where}: {info['message'] or 'an assert failed'}"})

    for t in tests:
        src = t["code"]
        quiet = Out("stdout", quiet=True)
        o = sys.stdout
        sys.stdout = quiet
        try:
            try:
                compiled = compile(src, "test", "eval")
                ok = bool(eval(compiled, env))
                msg = "" if ok else "Not yet. Check the task and try again."
            except SyntaxError:
                exec(compile(src, "test", "exec"), env)
                ok, msg = True, ""
        except AssertionError as e:
            ok, msg = False, str(e) or "An assert in this check failed."
        except BaseException as e:
            info = error_info(e)
            ok = False
            msg = f"{info['type']}: {info['message']}"
            if info["tip"]:
                msg += f" {info['tip']}"
        finally:
            sys.stdout = o
        results.append({"name": t["name"], "passed": ok, "message": msg})
    return results


def event(label, value_json="null"):
    out = Out("stdout")
    err = Out("stderr")
    old = sys.stdout, sys.stderr
    sys.stdout, sys.stderr = out, err
    error = None
    try:
        hmi._press(label, json.loads(value_json))
    except BaseException as e:
        error = error_info(e)
    finally:
        sys.stdout, sys.stderr = old
    return json.dumps({"ok": error is None, "error": error, "hmi": hmi._snapshot()}, default=str)


def tick(timer_id):
    out = Out("stdout")
    old = sys.stdout
    sys.stdout = out
    error = None
    try:
        hmi._tick(1, int(timer_id))
    except BaseException as e:
        error = error_info(e)
    finally:
        sys.stdout = old
    return json.dumps({"ok": error is None, "error": error, "hmi": hmi._snapshot()}, default=str)


# ─────────────────────────── live checks ───────────────────────────
class _Names(ast.NodeVisitor):
    def __init__(self):
        self.stored = set()
        self.loaded = []  # (name, line, col)
        self.while_true = []  # lines of while True without break

    def visit_Name(self, node):
        if isinstance(node.ctx, ast.Load):
            self.loaded.append((node.id, node.lineno, node.col_offset))
        else:
            self.stored.add(node.id)

    def _def(self, node):
        self.stored.add(node.name)
        args = node.args
        for a in args.posonlyargs + args.args + args.kwonlyargs:
            self.stored.add(a.arg)
        if args.vararg:
            self.stored.add(args.vararg.arg)
        if args.kwarg:
            self.stored.add(args.kwarg.arg)
        self.generic_visit(node)

    visit_FunctionDef = _def
    visit_AsyncFunctionDef = _def

    def visit_Lambda(self, node):
        args = node.args
        for a in args.posonlyargs + args.args + args.kwonlyargs:
            self.stored.add(a.arg)
        self.generic_visit(node)

    def visit_ClassDef(self, node):
        self.stored.add(node.name)
        self.generic_visit(node)

    def visit_Import(self, node):
        for a in node.names:
            self.stored.add((a.asname or a.name).split(".")[0])

    def visit_ImportFrom(self, node):
        for a in node.names:
            self.stored.add(a.asname or a.name)

    def visit_ExceptHandler(self, node):
        if node.name:
            self.stored.add(node.name)
        self.generic_visit(node)

    def visit_Global(self, node):
        self.stored.update(node.names)

    def visit_Nonlocal(self, node):
        self.stored.update(node.names)

    def visit_MatchAs(self, node):
        if node.name:
            self.stored.add(node.name)
        self.generic_visit(node)

    def visit_While(self, node):
        if isinstance(node.test, ast.Constant) and node.test.value is True:
            has_exit = any(isinstance(n, (ast.Break, ast.Return)) for n in ast.walk(node))
            if not has_exit:
                self.while_true.append(node.lineno)
        self.generic_visit(node)


def _compare_problems(tree):
    probs = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Compare):
            for op, right in zip(node.ops, node.comparators):
                if isinstance(op, (ast.Is, ast.IsNot)) and isinstance(right, ast.Constant) \
                        and right.value is not None and not isinstance(right.value, bool):
                    probs.append({"line": node.lineno, "level": "warn",
                                  "message": "Use == to compare values. 'is' checks if two things are the very same object."})
        if isinstance(node, ast.If) and isinstance(node.test, ast.Constant) and isinstance(node.test.value, str):
            probs.append({"line": node.lineno, "level": "warn",
                          "message": "This if always runs because a non-empty string counts as True."})
    return probs


def check(code, setup=""):
    problems = []
    try:
        tree = ast.parse(code, "main.py")
    except SyntaxError as e:
        msg, tip = describe_syntax(e)
        problems.append({"line": e.lineno, "level": "error", "message": f"{msg}. {tip}".strip()})
        return json.dumps(problems)

    given = set()
    if setup:
        try:
            v = _Names()
            v.visit(ast.parse(setup))
            given = v.stored
        except SyntaxError:
            pass

    v = _Names()
    v.visit(tree)
    known = v.stored | given | set(dir(builtins)) | {"hmi", "__name__", "__file__"}
    seen = set()
    for name, line, _col in v.loaded:
        if name in known or name in seen:
            continue
        seen.add(name)
        close = difflib.get_close_matches(name, sorted(known - set(dir(builtins)) | {
            "print", "input", "range", "len", "int", "str", "float", "list", "dict", "sum",
            "max", "min", "sorted", "round", "abs", "enumerate", "zip", "True", "False", "None"}), n=1, cutoff=0.75)
        hint = f" Did you mean {close[0]}?" if close else " Create it first with  " + name + " = ..."
        problems.append({"line": line, "level": "warn", "message": f"{name} isn't defined yet.{hint}"})

    for line in v.while_true:
        problems.append({"line": line, "level": "warn",
                         "message": "This while True loop has no break, so it never stops."})

    problems.extend(_compare_problems(tree))

    for i, text in enumerate(code.split("\n"), start=1):
        stripped = text.lstrip(" ")
        indent = len(text) - len(stripped)
        if "\t" in text[:indent + 1]:
            problems.append({"line": i, "level": "warn", "message": "This line uses a tab. Use 4 spaces instead."})
        elif stripped and indent % 4:
            problems.append({"line": i, "level": "info", "message": f"Indented by {indent} spaces. The usual step is 4."})

    if "input(" in code:
        problems.append({"line": None, "level": "info",
                         "message": "This program reads input(). Type one answer per line in the Input box before you run."})
    problems.sort(key=lambda p: (p["line"] or 0))
    return json.dumps(problems[:12])
`;
