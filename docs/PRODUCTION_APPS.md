# Pytml 2.7.0 Production Web Apps

Pytml scales smoothly from a 3-line beginner snippet to multi-module, production browser applications—with **zero TOML/JSON configuration files** and a **~47 KB gzipped (~172 KB min)** bridge that beats PyScript on speed, bundle weight, and simplicity.

---

## 1. Dual Engines: Instant MicroPython (`<py fast>`) or Full Pyodide

Need sub-second cold starts without downloading CPython's ~6 MB WASM? Add `fast` or `data-runtime="micropython"`:

```html
<!-- Page-wide instant MicroPython WASM (~200 KB) -->
<script src="https://pytml.js.org/pytml.min.js" data-runtime="micropython"></script>

<!-- Or per-block fast UI + background CPython/NumPy Worker together -->
<py fast>
  <btn id="run">Run Heavy Math</btn>
  <out id="status">Instant UI ready!</out>
</py>
<py id="engine" worker packages="numpy">
  import numpy as np
  def calc(vals): return float(np.mean(vals))
</py>
```

---

## 2. Two-Way Off-Main-Thread Web Workers (`<py worker>`)

Heavy NumPy/pandas crunching, CSV parsing, or ML inference runs off the UI thread—and workers can stream progress and DOM updates straight back to the page without requiring server COOP/COEP headers:

```html
<py id="engine" worker packages="numpy" files="weights.json">
  import json, numpy as np

  def analyze(values):
      progress(25, "Loading data")
      arr = np.array(values, dtype=float)
      progress(100, "Complete")
      say(f"Done ({len(arr)} rows)", to="status")
      return {"mean": float(arr.mean()), "std": float(arr.std())}
</py>

<py>
  @engine.on("progress")
  def on_prog(info):
      say(f"{info['value']}% — {info['label']}", to=progress_out)

  stats = await engine.analyze([12, 18, 24, 30])
</py>
```

Inside `<py worker>`:
- `ui.text(id, val)`, `ui.html(...)`, `ui.value(...)`, `ui.css(...)`, `ui.show(id)`, `ui.hide(id)`, `say(..., to=...)`, `download(...)` update the page live.
- `emit("progress", data)` and `progress(pct, label)` trigger `@engine.on(...)` hooks on the main thread.
- `await ui.get(id, "value")` reads DOM values asynchronously on any static host—and `ui.sync_get(id, "value")` uses `SharedArrayBuffer` automatically when `crossOriginIsolated` headers are enabled.

---

## 3. Multi-File VFS Mounting (`files="..."` & `await mount(...)`)

Mount helper modules, CSV datasets, JSON configs, or binary assets straight into Python's virtual filesystem—no `<py-config>` TOML file needed:

```html
<!-- Mount files for a block, or globally via <script data-files="..."> -->
<py files="helpers.py, data/sales.csv">
  import helpers
  with open("data/sales.csv") as f:
      print(helpers.summarize(f.read()))
</py>

<!-- Or dynamically inside Python -->
<py>
  await mount("extra_lib.py", {"local.csv": "/assets/q4.csv"})
</py>
```

Works identically across regular Pyodide `<py>`, fast MicroPython `<py fast>`, and `<py worker files="...">`.

---

## 4. Declarative Packages & Runtime Installs

Declare dependencies directly in HTML—no separate `py-config` file needed:

```html
<script src="https://pytml.js.org/pytml.min.js" data-packages="numpy, pandas"></script>

<py packages="scikit-learn, pyyaml">
  import sklearn, yaml
</py>

<py>
  await install("pyyaml")
</py>
```

Pytml resolves built-in Pyodide wheels (`loadPackage`) first and automatically falls back to `micropip.install(...)` for pure-Python PyPI packages.

---

## 5. Production Browser I/O Helpers

All included globally inside every `<py>` block:

- **`await read_file(file_input, binary=False)`** — reads `<input type="file">` into `{"name", "size", "type", "text"}` (or `"bytes"` when `binary=True`).
- **`download(filename, content, mime="text/plain;charset=utf-8")`** — triggers a browser download for generated CSV, JSON, SVG, or text reports.
- **`params()`** — parses `window.location.search` query parameters into a Python `dict`.
- **`await copy_text(text)`** — copies generated output to the clipboard cleanly.
- **`save(key, value)` / `load(key, default=None)` / `forget(key)`** — JSON persistence in `localStorage`.
- **`@on_error`** — app-wide Python exception hook alongside DOM lifecycle events (`pytml:ready`, `pytml:error`, `pytml:worker-event`).

See [`/examples/production-app.html`](/examples/production-app.html) for a live CSV analytics studio using these together.
