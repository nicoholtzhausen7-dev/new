# Pocket Python

A phone-first app for learning Python. You write real code, test it, run it and build a touch **HMI** (operator panel) that runs on your phone.

Python runs inside the browser through [Pyodide](https://pyodide.org), so there is no server to set up. Open the page on your phone and tap **Add to Home Screen** to use it like an app. After the first visit it also works offline.

## What's inside

**Learn.** There are 17 short lessons in three tracks:

| Track | Lessons |
| --- | --- |
| Python basics | print, variables, maths, strings and f-strings, if/elif/else, lists, for loops, while loops, functions, dictionaries |
| Testing your code | `assert`, `try`/`except`, pytest-style `test_` functions |
| Build a phone HMI | gauges and indicators, buttons and state, a live tank with an alarm, a setpoint slider |

Each lesson has an explanation, a task, hints you reveal one at a time, and a **Test** button. The test checks your code against the task, including edge cases. Your progress and code are saved on the device.

**Suggestions as you type:**

- **Completion chips** above the keyboard. These cover your own variables and functions, keywords as ready-made blocks (`for … in range():`), builtins, string, list and dict methods, `random`/`math` members and the whole `hmi` API.
- **Signature help.** While you are inside a call it shows something like `hmi.gauge(label, value, min=0, max=100, …)`, with the current argument in bold.
- **Live checks** about half a second after you stop typing. These catch a missing colon, `=` where you meant `==`, misspelled names (*"`totl` isn't defined yet. Did you mean `total`?"*), `while True` with no `break`, tabs, and odd indentation. Tap a problem to jump to its line.
- **Plain-English errors** when a program fails, with the line number and how to fix it.
- **A row of coding keys** for symbols that are awkward on a phone keyboard: indent and unindent, `( )`, `:`, quotes, `[ ]`, `=`, cursor arrows and undo. Pressing Enter after a colon indents for you.

**Run and test:**

- Output streams in as the program runs.
- `input()` reads its answers from an **Input** box.
- A program that runs longer than 10 seconds is stopped, and the app suggests what to check. **Stop** works at any time.

**The `hmi` module.** It draws a panel from Python:

```python
hmi.title("Pump station 3")
hmi.gauge("Pressure", 6.2, min=0, max=10, unit="bar", warn=7, alarm=9)
hmi.tank("Wet well", 45)
hmi.trend("Level", 45)              # each call adds a point
hmi.indicator("High level", True, color="red")
hmi.text("Status", "Filling")
hmi.button("Start", on_press)       # on_press()
hmi.switch("Pump", False, on_flip)  # on_flip(on)
hmi.slider("Setpoint", 50, min=0, max=100, on_change=f)  # f(value)
hmi.every(0.5, scan)                # call scan() twice a second, like a PLC scan
```

Calling a widget again with the same label updates it. The panel follows high-performance HMI practice: it stays grey while things are normal and only uses colour for state and alarms. The **Panel** tab shows it full screen. The Playground's *Pump station HMI* template is a complete example.

## Run it

It is a static site, so any web server works:

```bash
python3 -m http.server 8000
# open http://localhost:8000 (or http://<your-computer's-IP>:8000 on your phone)
```

**Put it on your phone permanently** with GitHub Pages: in the repository go to *Settings → Pages*, choose *Deploy from a branch*, pick the branch and `/ (root)`. You can then open the `https://<user>.github.io/<repo>/` link on your phone and add it to your home screen.

Pyodide (about 13 MB) loads from the jsDelivr CDN on the first visit and is cached after that. To host it yourself, copy the Pyodide 0.26.4 files into a `pyodide/` folder and set `pyodideBase: "pyodide/"` in `index.html`.

## Project layout

```
index.html            app shell (three screens: Learn, Code, Panel)
css/app.css           all styling, light and dark themes
js/app.js             screens, saving progress, run/test flow, HMI timers
js/lessons.js         lessons, tests, hints and Playground templates
js/editor.js          the code editor, coding keys and suggestion bar
js/suggest.js         completion and signature-help engine (pure functions)
js/highlight.js       Python syntax highlighting
js/python.js          talks to the Python worker; restarts it on timeout
js/worker.js          loads Pyodide in a Web Worker
js/runtime.py.js      the Python side: running code, tests, live checks, hmi module
js/hmi-view.js        draws the operator panel
sw.js                 offline cache
```

### Adding a lesson

Add an object to `LESSONS` in `js/lessons.js`. Each test is a Python expression that must be true, for example `area(3, 4) == 12`. Tests can use everything the learner defined plus:

- `_output`: all printed text
- `_source`: the learner's code
- `_run_with(temp=5)`: re-runs the code with different given values and returns its variables
- `hmi._press(label, value)` and `hmi._tick(n)`: simulate taps and timer ticks

Include a `solution`: the test suite checks that it passes and that the starter code does not.

## Tests

```bash
python3 tests/test_runtime.py          # runtime + every lesson, under CPython (fast)
node --test tests/suggest.test.mjs     # completion and signature help
PYODIDE_DIR=/path/to/pyodide node tests/e2e.mjs   # real browser + real Pyodide (Playwright)
```
