"""Checks the Python runtime and every lesson without a browser.

For each lesson:
  * the reference solution passes every test, and
  * the untouched starter code does not (so the lesson actually asks for something).

Run:  python3 tests/test_runtime.py
"""
import json
import pathlib
import re
import subprocess
import sys
import types
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent


def load_runtime():
    src = (ROOT / "js" / "runtime.py.js").read_text()
    code = re.search(r"String\.raw`(.*)`;\s*$", src, re.S).group(1)
    emitted = []
    js = types.ModuleType("js")
    js.emit_out = lambda kind, text: emitted.append((kind, text))
    sys.modules["js"] = js
    ns = {"__name__": "pocket_runtime"}
    exec(compile(code, "runtime.py", "exec"), ns)
    return ns, emitted


def load_lessons():
    out = subprocess.run(
        ["node", "--input-type=module", "-e",
         "import(process.argv[1]).then(m => process.stdout.write(JSON.stringify({lessons: m.LESSONS, templates: m.TEMPLATES})))",
         (ROOT / "js" / "lessons.js").as_uri()],
        check=True, capture_output=True, text=True,
    )
    return json.loads(out.stdout)


RT, EMITTED = load_runtime()
DATA = load_lessons()


def run(code, setup="", stdin="", tests=None):
    EMITTED.clear()
    return json.loads(RT["run"](code, setup, stdin, json.dumps(tests)))


class LessonTests(unittest.TestCase):
    def test_solutions_pass(self):
        for lesson in DATA["lessons"]:
            with self.subTest(lesson=lesson["id"]):
                res = run(lesson["solution"], lesson.get("setup", ""), "", lesson["tests"])
                self.assertIsNone(res["error"], res["error"])
                failed = [t for t in res["tests"] if not t["passed"]]
                self.assertEqual(failed, [], f"{lesson['id']}: {failed}")

    def test_starters_do_not_pass(self):
        for lesson in DATA["lessons"]:
            with self.subTest(lesson=lesson["id"]):
                res = run(lesson["starter"], lesson.get("setup", ""), "", lesson["tests"])
                self.assertFalse(all(t["passed"] for t in res["tests"]), f"{lesson['id']} starter already passes")

    def test_solutions_have_no_lint_errors(self):
        for lesson in DATA["lessons"]:
            with self.subTest(lesson=lesson["id"]):
                problems = json.loads(RT["check"](lesson["solution"], lesson.get("setup", "")))
                self.assertEqual([p for p in problems if p["level"] != "info"], [])

    def test_templates_run(self):
        for t in DATA["templates"]:
            with self.subTest(template=t["id"]):
                res = run(t["code"], "", t.get("stdin", ""))
                self.assertIsNone(res["error"], res["error"])


class RuntimeTests(unittest.TestCase):
    def test_stdout_is_streamed(self):
        run('print("a")\nprint("b", end="")')
        self.assertEqual("".join(t for k, t in EMITTED if k == "stdout"), "a\nb")

    def test_name_error_suggests_spelling(self):
        res = run('name = "Ada"\nprint(naem)')
        self.assertEqual(res["error"]["type"], "NameError")
        self.assertEqual(res["error"]["line"], 2)
        self.assertIn("Did you mean name?", res["error"]["tip"])

    def test_syntax_error_line_and_tip(self):
        res = run("x = 1\nif x > 0\n    print(x)")
        self.assertEqual(res["error"]["type"], "SyntaxError")
        self.assertEqual(res["error"]["line"], 2)
        self.assertIn("colon", res["error"]["tip"])

    def test_input_uses_stdin_lines(self):
        res = run('a = input("A? ")\nb = input()\nprint(a + b)', stdin="1\n2\n")
        self.assertIsNone(res["error"])
        out = "".join(t for k, t in EMITTED if k == "stdout")
        self.assertIn("A? 1\n", out)
        self.assertTrue(out.endswith("12\n"))

    def test_input_runs_out(self):
        res = run("input()\ninput()", stdin="only one")
        self.assertEqual(res["error"]["type"], "NeedInput")

    def test_hmi_events_and_timers(self):
        code = (
            "n = 0\n"
            "def bump():\n    global n\n    n += 1\n    hmi.text('Count', n)\n"
            "hmi.button('Add', bump)\n"
            "hmi.switch('Pump', False, lambda on: hmi.indicator('Run', on))\n"
            "hmi.every(1, bump)\n"
        )
        res = run(code)
        self.assertEqual([w["label"] for w in res["hmi"]["widgets"]], ["Add", "Pump"])
        self.assertEqual(len(res["hmi"]["timers"]), 1)
        snap = json.loads(RT["event"]("Add", "null"))["hmi"]
        self.assertEqual(snap["widgets"][-1], {"label": "Count", "kind": "text", "value": "1"})
        snap = json.loads(RT["event"]("Pump", "true"))["hmi"]
        self.assertTrue([w for w in snap["widgets"] if w["label"] == "Run"][0]["value"])
        snap = json.loads(RT["tick"](str(res["hmi"]["timers"][0]["id"])))["hmi"]
        self.assertEqual([w for w in snap["widgets"] if w["label"] == "Count"][0]["value"], "2")

    def test_hmi_import_style(self):
        res = run("import hmi\nfrom hmi import gauge\ngauge('P', 3)")
        self.assertIsNone(res["error"])
        self.assertEqual(res["hmi"]["widgets"][0]["value"], 3)

    def test_hmi_bad_value_is_explained(self):
        res = run("hmi.gauge('P', 'high')")
        self.assertEqual(res["error"]["type"], "TypeError")
        self.assertIn("must be a number", res["error"]["message"])

    def test_user_test_functions_are_run(self):
        res = run("def test_ok():\n    assert 1\ndef test_bad():\n    assert 1 == 2, 'nope'", tests=[])
        names = {t["name"]: t["passed"] for t in res["tests"]}
        self.assertEqual(names, {"Your test_ok() passes": True, "Your test_bad() passes": False})

    def test_error_fails_tests_cleanly(self):
        res = run("print(1/0)", tests=[{"name": "x", "code": "True"}])
        self.assertEqual(len(res["tests"]), 1)
        self.assertFalse(res["tests"][0]["passed"])
        self.assertIn("ZeroDivisionError", res["tests"][0]["message"])


class CheckTests(unittest.TestCase):
    def check(self, code, setup=""):
        return json.loads(RT["check"](code, setup))

    def test_missing_colon(self):
        p = self.check("for i in range(3)\n    print(i)")
        self.assertEqual(p[0]["level"], "error")
        self.assertEqual(p[0]["line"], 1)
        self.assertIn("colon", p[0]["message"])

    def test_assignment_in_if(self):
        p = self.check("x = 1\nif x = 1:\n    pass")
        self.assertIn("==", p[0]["message"])

    def test_undefined_with_suggestion(self):
        p = self.check("total = 3\nprint(totl)")
        self.assertEqual(p[0]["line"], 2)
        self.assertIn("Did you mean total?", p[0]["message"])

    def test_given_names_are_known(self):
        self.assertEqual(self.check("print(temp)", "temp = 1"), [])

    def test_while_true_without_break(self):
        p = self.check("while True:\n    print(1)")
        self.assertTrue(any("never stops" in x["message"] for x in p))

    def test_odd_indent(self):
        p = self.check("if True:\n  print(1)")
        self.assertTrue(any(x["level"] == "info" and x["line"] == 2 for x in p))

    def test_clean_code(self):
        self.assertEqual(self.check("def f(a, *rest, **kw):\n    return [x for x in rest]\nprint(f(1))"), [])


if __name__ == "__main__":
    unittest.main(verbosity=1)
