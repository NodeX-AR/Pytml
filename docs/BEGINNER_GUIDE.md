# Pytml 2.7.0 Beginner Guide

Pytml 2.7.0 keeps **100% of v2.6 features intact** (`<py1>`, `<btn1>`, `.on("click", ...)`, `pytml.game`, etc.) while making everyday scripts shorter, cleaner, and friendlier for beginners.

---

## 1. Zero-Boilerplate Event Decorators

You no longer need a dummy `event` parameter or string event names for common controls:

```html
<py>
  <txt id="name">Your name</txt>
  <btn id="go">Greet Me</btn>
  <out id="msg"></out>

  @on(go)
  def greet():
      say(f"Hello, {name.value}!", to=msg)
</py>
```

- `@on(button)` automatically listens for `"click"`.
- `@on(input_box)` automatically listens for `"input"`.
- `@on(form)` automatically listens for `"submit"` and calls `prevent_default()`.
- Element shortcuts also work as decorators: `@go.click`, `@name.input`, `@form.submit`.
- Event handlers work with **0 arguments** (`def greet():`) or **1 argument** (`def greet(e):`).

---

## 2. Named Inline UI Tags

Along with numbered tags (`<btn1>`, `<txt1>`, `<input1>`), Pytml 2.7 lets you write readable named tags inside `<py>`:

| Tag | Renders | Purpose |
| --- | --- | --- |
| `<btn id="go">Click</btn>` | `<button id="go">` | Clickable button |
| `<txt id="name">Hint</txt>` | `<input type="text" id="name">` | Text input |
| `<num id="age" value="18">` | `<input type="number" id="age">` | Number input (`age.num`) |
| `<slider id="vol" min="0" max="100">` | `<input type="range" id="vol">` | Range slider (`vol.num`) |
| `<out id="res">...</out>` | `<div id="res" class="pytml-out">` | Output area |
| `<box id="panel">...</box>` | `<div id="panel" class="pytml-box">` | Toggleable container |

---

## 3. Numbers, Visibility, CSS & Output Helpers

- `el.num` — parses `el.value` (or `el.text`) cleanly into an `int` or `float` (returns `0` if empty).
- `el.show()`, `el.hide()`, `el.toggle()` — show/hide any element cleanly.
- `el.css("color", "lime")` or `el.css({"background-color": "#111", "color": "#fff"})` — get or set inline CSS.
- `say("Done!", to=res)` — writes text directly to an element (`say("Hi")` without `to=` prints normally).
- `name = ask("What is your name?")` — clean beginner alias for `input()` (works with or without `await`).
- Indented `<py>` blocks inside HTML are automatically dedented before execution!

---

## 4. Timers in Seconds

```python
seconds = 0

@every(1)
def tick():
    global seconds
    seconds += 1
    say(f"{seconds}s", to=timer_out)
    if seconds >= 10:
        tick.stop()

@after(2.5)
def banner():
    note.show()
```

---

## 5. Simple JSON Storage & HTTP Helpers

```python
save("user", {"name": "Ada", "level": 3})
profile = load("user", default={"name": "Guest", "level": 1})
forget("user")

data = await fetch_json("https://api.example.com/stats")
res = await post_json("/api/score", {"score": 100})
```

---

## 6. Ready for Production Apps?

Once you outgrow single-block scripts, Pytml scales without changing frameworks:
- Add `fast` (`<py fast>`) or `data-runtime="micropython"` for instant ~200 KB MicroPython boot, or mix `<py fast>` UI with Pyodide compute.
- Add `worker` (`<py id="engine" worker>`) for two-way off-thread Python (`@engine.on("progress")`, live `ui.*` updates, and auto `SharedArrayBuffer`).
- Add `files="helpers.py, data.csv"` or `await mount(...)` to import external modules and datasets with zero TOML config files.
- Add `packages="numpy, pandas"` or `await install("pyyaml")` for PyPI dependencies.
- Use `await read_file(file_input)`, `download("out.csv", text)`, `params()`, and `@on_error`.

See the [Production Web Apps Guide](PRODUCTION_APPS.md) and [Secure Code Guide](SECURE_CODE.md).
