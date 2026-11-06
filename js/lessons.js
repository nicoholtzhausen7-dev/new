// Lesson catalogue for Pocket Python.
//
// Each lesson:
//   id        stable key used for saved progress
//   track     group shown on the Learn screen
//   title     short name
//   body      HTML explanation (keep it short: it is read on a phone)
//   task      what the learner must do
//   setup     Python run before the learner's code (values "given" to them)
//   starter   code placed in the editor the first time
//   solution  a reference answer (used by the automated test suite, never shown)
//   tests     [{name, code}] — code is a Python expression that must be truthy,
//             or statements that raise AssertionError on failure.
//             Available inside tests: everything the learner defined, plus
//             _output (all printed text), _source (the learner's code),
//             _run_with(**values) (re-run the code with new given values and
//             return its variables as a dict), and hmi.
//   hints     revealed one at a time

export const TRACKS = [
  { id: "basics", name: "Python basics", blurb: "Write and run your first programs." },
  { id: "testing", name: "Testing your code", blurb: "Prove your code works, and handle errors." },
  { id: "hmi", name: "Build a phone HMI", blurb: "Gauges, buttons and alarms you can tap." },
];

export const LESSONS = [
  // ───────────────────────────── Basics ─────────────────────────────
  {
    id: "hello",
    track: "basics",
    title: "Say hello",
    body: `<p><code>print()</code> shows text on the screen. Text goes inside quotes, and is called a <em>string</em>.</p>
<pre>print("Good morning")</pre>
<p>Press <b>Run</b> to see what a program prints. Press <b>Test</b> to check your answer.</p>`,
    task: `Print exactly: <code>Hello, world!</code>`,
    starter: `# Type your code below, then press Run\n`,
    solution: `print("Hello, world!")`,
    tests: [
      { name: "Prints Hello, world!", code: `"Hello, world!" in _output` },
    ],
    hints: [
      "Start typing pr and tap the print( ) suggestion.",
      "Put the text in quotes inside the brackets: print(\"...\")",
      "print(\"Hello, world!\")",
    ],
  },
  {
    id: "variables",
    track: "basics",
    title: "Variables",
    body: `<p>A <em>variable</em> is a name that holds a value. Use <code>=</code> to store something.</p>
<pre>pump = "P-101"
speed = 1450
print(pump, speed)</pre>
<p>Text needs quotes. Whole numbers (<em>integers</em>) do not.</p>`,
    task: `Make a variable <code>city</code> holding the name of a city, and <code>year</code> holding a whole number. Print both.`,
    starter: `city = \nyear = \n`,
    solution: `city = "Cape Town"\nyear = 2026\nprint(city, year)`,
    tests: [
      { name: "city is some text", code: `isinstance(city, str) and len(city) > 0` },
      { name: "year is a whole number", code: `isinstance(year, int)` },
      { name: "Both are printed", code: `city in _output and str(year) in _output` },
    ],
    hints: [
      "Text goes in quotes: city = \"Paris\"",
      "Numbers have no quotes: year = 2026",
      "print can take several values separated by commas: print(city, year)",
    ],
  },
  {
    id: "math",
    track: "basics",
    title: "Numbers and maths",
    body: `<p>Python is a calculator. <code>+ - * /</code> work as you expect.</p>
<pre>7 / 2    # 3.5   (normal division)
7 // 2   # 3     (whole times it fits)
7 % 2    # 1     (what is left over)</pre>`,
    task: `A machine ran for <code>minutes = 135</code>. Work out <code>hours</code> (whole hours) and <code>leftover</code> (minutes left over). Print them.`,
    starter: `minutes = 135\n\nhours = \nleftover = \n`,
    solution: `minutes = 135\nhours = minutes // 60\nleftover = minutes % 60\nprint(hours, leftover)`,
    tests: [
      { name: "hours is 2", code: `hours == 2` },
      { name: "leftover is 15", code: `leftover == 15` },
      { name: "Uses // and %", code: `"//" in _source and "%" in _source` },
    ],
    hints: [
      "There are 60 minutes in an hour.",
      "hours = minutes // 60",
      "leftover = minutes % 60",
    ],
  },
  {
    id: "strings",
    track: "basics",
    title: "Strings and f-strings",
    body: `<p>Strings have <em>methods</em>, tools you call with a dot:</p>
<pre>"motor".upper()     # "MOTOR"
"ada".title()       # "Ada"</pre>
<p>An <em>f-string</em> puts values inside text using <code>{ }</code>:</p>
<pre>level = 80
print(f"Tank is {level}% full")</pre>`,
    task: `Join <code>first</code> and <code>last</code> into <code>full</code> as <code>"Ada Lovelace"</code> (with capitals), then print <code>Hello, Ada Lovelace!</code> using an f-string.`,
    starter: `first = "ada"\nlast = "lovelace"\n\nfull = \n`,
    solution: `first = "ada"\nlast = "lovelace"\nfull = f"{first} {last}".title()\nprint(f"Hello, {full}!")`,
    tests: [
      { name: "full is \"Ada Lovelace\"", code: `full == "Ada Lovelace"` },
      { name: "Prints the greeting", code: `"Hello, Ada Lovelace!" in _output` },
      { name: "Uses an f-string", code: `'f"' in _source or "f'" in _source` },
    ],
    hints: [
      "Type first. and look at the suggestions: there is a method that capitalises words.",
      "full = f\"{first} {last}\".title()",
      "print(f\"Hello, {full}!\")",
    ],
  },
  {
    id: "if",
    track: "basics",
    title: "Making decisions",
    body: `<p><code>if</code> runs code only when something is true. Note the colon and the indented block.</p>
<pre>if pressure > 8:
    print("Too high")
elif pressure < 2:
    print("Too low")
else:
    print("OK")</pre>
<p>Compare with <code>==</code>, <code>!=</code>, <code>&lt;</code>, <code>&gt;</code>, <code>&lt;=</code>, <code>&gt;=</code>.</p>`,
    task: `A value <code>temp</code> is given to you. Set <code>status</code> to <code>"hot"</code> if temp is above 30, <code>"cold"</code> if below 15, otherwise <code>"ok"</code>. The test tries several temperatures.`,
    setup: `temp = 22`,
    starter: `# temp is already set for you. Try: print(temp)\n\n`,
    solution: `if temp > 30:\n    status = "hot"\nelif temp < 15:\n    status = "cold"\nelse:\n    status = "ok"\nprint(status)`,
    tests: [
      { name: "temp = 35 gives \"hot\"", code: `_run_with(temp=35)["status"] == "hot"` },
      { name: "temp = 5 gives \"cold\"", code: `_run_with(temp=5)["status"] == "cold"` },
      { name: "temp = 22 gives \"ok\"", code: `_run_with(temp=22)["status"] == "ok"` },
      { name: "Edge: temp = 30 gives \"ok\"", code: `_run_with(temp=30)["status"] == "ok"` },
      { name: "Edge: temp = 15 gives \"ok\"", code: `_run_with(temp=15)["status"] == "ok"` },
    ],
    hints: [
      "Start with: if temp > 30:",
      "Lines inside the if must be indented by 4 spaces. The editor does this after a colon.",
      "Use elif temp < 15: and then else:",
    ],
  },
  {
    id: "lists",
    track: "basics",
    title: "Lists",
    body: `<p>A <em>list</em> holds many values in order.</p>
<pre>readings = [4.1, 4.3, 3.9]
readings.append(4.0)   # add to the end
len(readings)          # 4
max(readings)          # 4.3
readings[0]            # 4.1 (counting starts at 0)</pre>`,
    task: `Add <code>100</code> to the end of <code>scores</code>. Then set <code>best</code> to the highest score and <code>average</code> to the mean (sum divided by count).`,
    starter: `scores = [72, 95, 88, 61]\n\n`,
    solution: `scores = [72, 95, 88, 61]\nscores.append(100)\nbest = max(scores)\naverage = sum(scores) / len(scores)\nprint(best, average)`,
    tests: [
      { name: "100 was appended", code: `scores == [72, 95, 88, 61, 100]` },
      { name: "best is 100", code: `best == 100` },
      { name: "average is 83.2", code: `abs(average - 83.2) < 1e-9` },
    ],
    hints: [
      "scores.append(100)",
      "max(), sum() and len() all take a list.",
      "average = sum(scores) / len(scores)",
    ],
  },
  {
    id: "for",
    track: "basics",
    title: "For loops",
    body: `<p>A <code>for</code> loop repeats code once for each item.</p>
<pre>for tag in ["TT-01", "TT-02"]:
    print(tag)</pre>
<p><code>enumerate()</code> gives you a counter too:</p>
<pre>for n, tag in enumerate(tags, start=1):
    print(n, tag)</pre>`,
    task: `Print the shopping list as a numbered list, like <code>1. eggs</code>, <code>2. milk</code>, <code>3. bread</code>.`,
    starter: `items = ["eggs", "milk", "bread"]\n\n`,
    solution: `items = ["eggs", "milk", "bread"]\nfor n, item in enumerate(items, start=1):\n    print(f"{n}. {item}")`,
    tests: [
      { name: "Line 1 is \"1. eggs\"", code: `"1. eggs" in _output.splitlines()` },
      { name: "Line 2 is \"2. milk\"", code: `"2. milk" in _output.splitlines()` },
      { name: "Line 3 is \"3. bread\"", code: `"3. bread" in _output.splitlines()` },
      { name: "Uses a for loop", code: `"for " in _source` },
    ],
    hints: [
      "for n, item in enumerate(items, start=1):",
      "Inside the loop, print with an f-string.",
      "print(f\"{n}. {item}\")",
    ],
  },
  {
    id: "while",
    track: "basics",
    title: "While loops",
    body: `<p>A <code>while</code> loop repeats <em>as long as</em> something is true. Make sure it can stop, or it runs forever.</p>
<pre>level = 0
while level < 100:
    level = level + 25
print("Full")</pre>`,
    task: `Count down from 5 to 1, printing each number on its own line, then print <code>Liftoff!</code>.`,
    starter: `count = 5\n\n`,
    solution: `count = 5\nwhile count > 0:\n    print(count)\n    count -= 1\nprint("Liftoff!")`,
    tests: [
      { name: "Prints 5 4 3 2 1 then Liftoff!", code: `_output.split() == ["5", "4", "3", "2", "1", "Liftoff!"]` },
      { name: "Uses a while loop", code: `"while " in _source` },
    ],
    hints: [
      "while count > 0:",
      "Inside the loop print count, then make it smaller: count -= 1",
      "Print Liftoff! after the loop, with no indent.",
    ],
  },
  {
    id: "functions",
    track: "basics",
    title: "Functions",
    body: `<p>A <em>function</em> is reusable code with a name. <code>return</code> sends a result back.</p>
<pre>def double(x):
    return x * 2

double(21)   # 42</pre>`,
    task: `Write a function <code>area(width, height)</code> that returns the area of a rectangle.`,
    starter: `def area(width, height):\n    \n`,
    solution: `def area(width, height):\n    return width * height\n\nprint(area(3, 4))`,
    tests: [
      { name: "area(3, 4) == 12", code: `area(3, 4) == 12` },
      { name: "area(0, 5) == 0", code: `area(0, 5) == 0` },
      { name: "area(2.5, 2) == 5.0", code: `area(2.5, 2) == 5.0` },
    ],
    hints: [
      "The body of the function is indented under def.",
      "Use return, not print, so the result comes back.",
      "return width * height",
    ],
  },
  {
    id: "dicts",
    track: "basics",
    title: "Dictionaries",
    body: `<p>A <em>dictionary</em> maps keys to values.</p>
<pre>setpoints = {"TIC-1": 65, "TIC-2": 80}
setpoints["TIC-1"]        # 65
"TIC-3" in setpoints      # False
setpoints.get("TIC-3", 0) # 0 (default when missing)</pre>`,
    task: `Write <code>in_stock(stock, item)</code> that returns <code>True</code> only when the item exists <em>and</em> its count is above 0.`,
    starter: `stock = {"apples": 5, "pears": 0}\n\ndef in_stock(stock, item):\n    \n`,
    solution: `stock = {"apples": 5, "pears": 0}\n\ndef in_stock(stock, item):\n    return stock.get(item, 0) > 0\n\nprint(in_stock(stock, "apples"))`,
    tests: [
      { name: "apples are in stock", code: `in_stock({"apples": 5, "pears": 0}, "apples") is True` },
      { name: "pears (0 left) are not", code: `in_stock({"apples": 5, "pears": 0}, "pears") is False` },
      { name: "Missing items are not", code: `in_stock({"apples": 5}, "kiwi") is False` },
    ],
    hints: [
      "stock.get(item, 0) gives 0 when the item is missing.",
      "A comparison like x > 0 is already True or False.",
      "return stock.get(item, 0) > 0",
    ],
  },

  // ───────────────────────────── Testing ─────────────────────────────
  {
    id: "assert",
    track: "testing",
    title: "Check with assert",
    body: `<p><code>assert</code> checks that something is true. If it is not, Python stops with an <code>AssertionError</code>. This is the simplest kind of test.</p>
<pre>def add(a, b):
    return a + b

assert add(2, 3) == 5
assert add(-1, 1) == 0</pre>
<p>Write the test first, then the code to pass it.</p>`,
    task: `Write <code>celsius_to_f(c)</code> (the formula is c × 9 / 5 + 32) and at least two <code>assert</code> lines that check it.`,
    starter: `def celsius_to_f(c):\n    \n\n# Your checks:\n`,
    solution: `def celsius_to_f(c):\n    return c * 9 / 5 + 32\n\nassert celsius_to_f(0) == 32\nassert celsius_to_f(100) == 212\nprint("All checks passed")`,
    tests: [
      { name: "0 °C is 32 °F", code: `celsius_to_f(0) == 32` },
      { name: "100 °C is 212 °F", code: `celsius_to_f(100) == 212` },
      { name: "-40 °C is -40 °F", code: `celsius_to_f(-40) == -40` },
      { name: "You wrote 2+ asserts", code: `_source.count("assert ") >= 2` },
    ],
    hints: [
      "return c * 9 / 5 + 32",
      "assert celsius_to_f(0) == 32",
      "Try a wrong assert on purpose to see what a failing test looks like.",
    ],
  },
  {
    id: "try",
    track: "testing",
    title: "Handle errors",
    body: `<p>Some errors are expected. <code>try</code> / <code>except</code> catches them so the program keeps going.</p>
<pre>try:
    value = int("abc")
except ValueError:
    value = 0</pre>`,
    task: `Write <code>safe_divide(a, b)</code> that returns <code>a / b</code>, but returns <code>None</code> when <code>b</code> is 0. Use try/except.`,
    starter: `def safe_divide(a, b):\n    \n`,
    solution: `def safe_divide(a, b):\n    try:\n        return a / b\n    except ZeroDivisionError:\n        return None`,
    tests: [
      { name: "safe_divide(6, 3) == 2", code: `safe_divide(6, 3) == 2` },
      { name: "safe_divide(1, 0) is None", code: `safe_divide(1, 0) is None` },
      { name: "Uses try/except", code: `"try:" in _source and "except" in _source` },
    ],
    hints: [
      "Dividing by zero raises ZeroDivisionError.",
      "Put return a / b inside try:",
      "except ZeroDivisionError:\n    return None",
    ],
  },
  {
    id: "testfns",
    track: "testing",
    title: "Test functions",
    body: `<p>Real projects keep tests in functions whose names start with <code>test_</code>. Tools like <em>pytest</em> find and run them for you.</p>
<pre>def test_add():
    assert add(2, 2) == 4</pre>
<p>Here, the <b>Test</b> button runs your <code>test_</code> functions too.</p>`,
    task: `Write <code>is_even(n)</code>, plus a <code>test_is_even()</code> function with at least two asserts.`,
    starter: `def is_even(n):\n    \n\ndef test_is_even():\n    \n`,
    solution: `def is_even(n):\n    return n % 2 == 0\n\ndef test_is_even():\n    assert is_even(4)\n    assert not is_even(7)`,
    tests: [
      { name: "is_even(4) is True", code: `is_even(4) is True` },
      { name: "is_even(7) is False", code: `is_even(7) is False` },
      { name: "is_even(0) is True", code: `is_even(0) is True` },
      { name: "test_is_even exists", code: `callable(globals().get("test_is_even"))` },
      { name: "test_is_even has 2+ asserts", code: `_source.count("assert") >= 2` },
    ],
    hints: [
      "n % 2 is 0 for even numbers.",
      "return n % 2 == 0",
      "Inside test_is_even: assert is_even(4) and assert not is_even(7)",
    ],
  },

  // ───────────────────────────── HMI ─────────────────────────────
  {
    id: "gauge",
    track: "hmi",
    title: "Your first gauge",
    body: `<p>An <em>HMI</em> (human–machine interface) is the screen an operator uses to watch and control a machine. The <code>hmi</code> module draws one on your phone.</p>
<pre>hmi.title("Boiler 1")
hmi.gauge("Pressure", 6.2, min=0, max=10, unit="bar")
hmi.indicator("Burner", True)</pre>
<p>After you press Run, open the <b>Panel</b> tab to see it.</p>`,
    task: `Show a gauge called <code>Temperature</code> at 72 (range 0 to 120, unit <code>°C</code>) and an indicator called <code>Heater</code> that is on.`,
    starter: `hmi.title("Oven")\n\n`,
    solution: `hmi.title("Oven")\nhmi.gauge("Temperature", 72, min=0, max=120, unit="°C")\nhmi.indicator("Heater", True)`,
    tests: [
      { name: "Temperature gauge exists", code: `hmi._widgets.get("Temperature", {}).get("kind") == "gauge"` },
      { name: "Temperature reads 72", code: `hmi._widgets["Temperature"]["value"] == 72` },
      { name: "Range is 0–120", code: `hmi._widgets["Temperature"]["min"] == 0 and hmi._widgets["Temperature"]["max"] == 120` },
      { name: "Heater indicator is on", code: `hmi._widgets.get("Heater", {}).get("kind") == "indicator" and hmi._widgets["Heater"]["value"] is True` },
    ],
    hints: [
      "Type hmi. to see what the module offers.",
      "hmi.gauge(\"Temperature\", 72, min=0, max=120, unit=\"°C\")",
      "hmi.indicator(\"Heater\", True)",
    ],
  },
  {
    id: "buttons",
    track: "hmi",
    title: "Buttons and state",
    body: `<p>A button runs a function when tapped. That function can change other widgets. Calling a widget again with the same label updates it.</p>
<pre>def horn():
    hmi.indicator("Horn", True, color="amber")

hmi.button("Sound horn", horn)
hmi.indicator("Horn", False)</pre>`,
    task: `Make a <code>Start</code> button that turns the <code>Motor</code> indicator on, and a <code>Stop</code> button that turns it off. The motor starts off.`,
    starter: `hmi.title("Conveyor")\nhmi.indicator("Motor", False)\n\ndef start():\n    \n\ndef stop():\n    \n\n`,
    solution: `hmi.title("Conveyor")\nhmi.indicator("Motor", False)\n\ndef start():\n    hmi.indicator("Motor", True)\n\ndef stop():\n    hmi.indicator("Motor", False)\n\nhmi.button("Start", start)\nhmi.button("Stop", stop)`,
    tests: [
      { name: "Motor starts off", code: `hmi._widgets["Motor"]["value"] is False` },
      { name: "Start and Stop buttons exist", code: `hmi._widgets.get("Start", {}).get("kind") == "button" and hmi._widgets.get("Stop", {}).get("kind") == "button"` },
      { name: "Tapping Start turns Motor on", code: `hmi._press("Start") or hmi._widgets["Motor"]["value"] is True` },
      { name: "Tapping Stop turns Motor off", code: `hmi._press("Stop") or hmi._widgets["Motor"]["value"] is False` },
    ],
    hints: [
      "Inside start(): hmi.indicator(\"Motor\", True)",
      "Pass the function name without brackets: hmi.button(\"Start\", start)",
      "Tap the buttons on the Panel tab to try it.",
    ],
  },
  {
    id: "tank",
    track: "hmi",
    title: "Live tank and alarm",
    body: `<p><code>hmi.every(seconds, fn)</code> calls a function again and again, like a PLC scan. Use it to simulate a process.</p>
<pre>level = 0

def scan():
    global level          # change the outer variable
    level = min(level + 5, 100)
    hmi.tank("Tank", level)

hmi.every(0.5, scan)</pre>
<p>Operators should only see colour when something is wrong. Use a red indicator for an alarm.</p>`,
    task: `Make a <code>Tank</code> that fills by 5 every half second up to 100, and a <code>High level</code> indicator (red) that turns on once the level is 90 or more.`,
    starter: `hmi.title("Tank farm")\nlevel = 0\n\ndef scan():\n    global level\n    \n\nhmi.every(0.5, scan)\n`,
    solution: `hmi.title("Tank farm")\nlevel = 0\n\ndef scan():\n    global level\n    level = min(level + 5, 100)\n    hmi.tank("Tank", level)\n    hmi.indicator("High level", level >= 90, color="red")\n\nscan()\nhmi.every(0.5, scan)`,
    tests: [
      { name: "A timer is running", code: `len(hmi._timers) >= 1` },
      { name: "Tank rises over time", code: `(hmi._tick(4) or True) and hmi._widgets.get("Tank", {}).get("kind") == "tank" and hmi._widgets["Tank"]["value"] >= 20` },
      { name: "High level is off below 90", code: `hmi._widgets.get("High level", {}).get("value") is False` },
      { name: "High level turns on at 90", code: `(hmi._tick(30) or True) and hmi._widgets["High level"]["value"] is True` },
      { name: "Level stops at 100", code: `hmi._widgets["Tank"]["value"] == 100` },
    ],
    hints: [
      "level = min(level + 5, 100) never goes past 100.",
      "hmi.tank(\"Tank\", level)",
      "hmi.indicator(\"High level\", level >= 90, color=\"red\")",
    ],
  },
  {
    id: "setpoint",
    track: "hmi",
    title: "Setpoint slider",
    body: `<p>A <em>setpoint</em> is the value you want a process to reach. A slider lets the operator choose it; the function gets the new value.</p>
<pre>def changed(value):
    hmi.text("Target", f"{value} rpm")

hmi.slider("Speed", 1200, min=0, max=3000, on_change=changed)</pre>`,
    task: `Make a slider <code>Setpoint</code> (0 to 100, starting at 50). When it changes, store the value in a variable <code>setpoint</code> and update a gauge <code>Valve</code> to the same value.`,
    starter: `hmi.title("Flow control")\nsetpoint = 50\nhmi.gauge("Valve", setpoint, unit="%")\n\ndef changed(value):\n    global setpoint\n    \n\n`,
    solution: `hmi.title("Flow control")\nsetpoint = 50\nhmi.gauge("Valve", setpoint, unit="%")\n\ndef changed(value):\n    global setpoint\n    setpoint = value\n    hmi.gauge("Valve", setpoint, unit="%")\n\nhmi.slider("Setpoint", 50, min=0, max=100, on_change=changed)`,
    tests: [
      { name: "Setpoint slider exists", code: `hmi._widgets.get("Setpoint", {}).get("kind") == "slider"` },
      { name: "Slider starts at 50", code: `hmi._widgets["Setpoint"]["value"] == 50` },
      { name: "Moving it to 80 updates setpoint", code: `hmi._press("Setpoint", 80) or setpoint == 80` },
      { name: "Moving it to 80 updates the Valve gauge", code: `hmi._widgets["Valve"]["value"] == 80` },
    ],
    hints: [
      "Inside changed: setpoint = value",
      "Then: hmi.gauge(\"Valve\", setpoint, unit=\"%\")",
      "hmi.slider(\"Setpoint\", 50, min=0, max=100, on_change=changed)",
    ],
  },
];

export const TEMPLATES = [
  {
    id: "blank",
    name: "Blank",
    note: "An empty file",
    code: `# Write anything you like and press Run\nprint("Hi!")\n`,
  },
  {
    id: "station",
    name: "Pump station HMI",
    note: "Tank, pump switch, setpoint, trend and alarms",
    code: `import random

hmi.title("Pump station 3")

level = 40.0
pump_on = False
setpoint = 60

def toggle_pump(on):
    global pump_on
    pump_on = on

def set_target(value):
    global setpoint
    setpoint = value

hmi.switch("Pump P-301", pump_on, toggle_pump)
hmi.slider("Level setpoint", setpoint, min=0, max=100, on_change=set_target)

def scan():
    global level, pump_on
    inflow = random.uniform(0.5, 2.0)
    outflow = 3.0 if pump_on else 0.0
    level = max(0.0, min(100.0, level + inflow - outflow))

    # Simple automatic control: start pump 5% above setpoint
    if level > setpoint + 5:
        pump_on = True
    elif level < setpoint - 5:
        pump_on = False

    hmi.tank("Wet well", round(level, 1), unit="%")
    hmi.trend("Level trend", level, min=0, max=100)
    hmi.switch("Pump P-301", pump_on, toggle_pump)
    hmi.gauge("Flow out", outflow * 12, min=0, max=50, unit="L/s")
    hmi.indicator("High level", level > 90, color="red")
    hmi.indicator("Pump running", pump_on, color="green")
    hmi.text("Status", "Pumping" if pump_on else "Filling")

scan()
hmi.every(0.5, scan)
`,
  },
  {
    id: "guess",
    name: "Guess the number",
    note: "Uses input(): type guesses in the Input box",
    code: `secret = 7
tries = 0

while True:
    guess = int(input("Your guess: "))
    tries += 1
    if guess < secret:
        print("Higher")
    elif guess > secret:
        print("Lower")
    else:
        print(f"Correct in {tries} tries!")
        break
`,
    stdin: "3\n9\n7\n",
  },
];
