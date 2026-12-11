# PYTML - Python in Your Browser
[![Wikidata](https://img.shields.io/badge/Wikidata-Q140185675-006699?logo=wikidata&logoColor=white)](https://www.wikidata.org/wiki/Q140185675)
[![Website](https://img.shields.io/badge/🌐%20Website-pytml.js.org-3b82f6?style=for-the-badge&logo=google-chrome&logoColor=white)](https://pytml.js.org/)
[![GitHub stars](https://img.shields.io/badge/⭐%20Star%20on%20GitHub-yellow?style=for-the-badge&logo=github&logoColor=black)](https://github.com/NodeX-AR/Pytml)
[![License](https://img.shields.io/github/license/NodeX-AR/Pytml)](https://github.com/NodeX-AR/Pytml/blob/main/LICENSE)
[![GitHub issues](https://img.shields.io/github/issues/NodeX-AR/Pytml)](https://github.com/NodeX-AR/Pytml/issues)
[![GitHub last commit](https://img.shields.io/github/last-commit/NodeX-AR/Pytml)](https://github.com/NodeX-AR/Pytml/commits/main)
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/15994/badge)](https://www.bestpractices.dev/projects/15994)

---
**English** | [日本語 (Japanese)](README_ja.md) | [Deutsch (German)](README_de.md) | [简体中文 (Chinese)](README_zh.md)
---
# Pytml Real world demo

![Demo](snake.gif)
---
**Run Python in your browser with zero configuration — no server, just a script tag.**

Pytml 2.7 is a lightweight JavaScript bridge (~47 KB gzipped / ~172 KB minified, including dual Pyodide + MicroPython engines, VFS mounting, two-way Web Workers, package loader, and Game Kit) built on **Pyodide 314.0.7** and **MicroPython 1.26.0**. It scales smoothly from 3-line beginner demos to production client web apps: bind events with `@on`, boot instantaneously with `<py fast>`, offload heavy compute with two-way `<py worker>` UI/progress + optional `SharedArrayBuffer`, mount multi-file workspaces via `files="..."`, declare PyPI packages with `packages="..."`, use browser file I/O, and protect logic with `<py sealed>` or `<py secure>`.
Pytml 2.7 keeps **100% backward compatibility** with all 2.6 APIs and embeds the lazy Game Kit (`pytml.game`).

> **Official Pyodide Related Project. Thank you to the Pyodide team for the support!**  
> **Featured in [Python Weekly Issue 772](https://www.pythonweekly.com/p/python-weekly-issue-772-november-19-2026)!**
---

## Quick Start

Add one line to your HTML:

```html
<script src="https://pytml.vercel.app/pytml.js"></script>
```

Then write beginner-friendly Python:

```html
<py>
  <txt id="name">Your name</txt>
  <btn id="go">Say Hi</btn>
  <out id="msg"></out>

  @on(go)
  def greet():
      say(f"Hi {name.value}!", to=msg)
</py>
```

## What's New in Pytml 2.7.0

### 1. Simpler Beginner Syntax (all v2.6 syntax still works)
- **Event decorators**: `@on(btn)`, `@on(input_el)`, `@on(form)` (auto-prevents submit), or `@btn.click` — works with 0-arg or 1-arg handlers.
- **Named inline tags**: `<btn id="...">`, `<txt id="...">`, `<num id="...">`, `<slider id="...">`, `<out id="...">`, `<box id="...">` (in addition to `<btn1>`, `<input1>`, `<txt1>`).
- **Seconds timers**: `@every(1)` and `@after(2.5)` with `.stop()`.
- **Handy shortcuts**: `el.num`, `el.show()`, `el.hide()`, `el.toggle()`, `el.css(...)`, `say(..., to=...)`, `ask()`, `save()` / `load()` / `forget()`, `fetch_json()`, `post_json()`.
- **Auto-dedent**: Indented `<py>` blocks inside HTML run cleanly without `IndentationError`.

See [docs/BEGINNER_GUIDE.md](docs/BEGINNER_GUIDE.md) for the full guide.

### 2. Secure Code & Zero-Server Sealed Bundles
Exchange data and values with external Python logic without exposing the Python source code to page scripts or View Source:

- **Sealed Python Modules (`<py sealed="logic.py">`)**: Isolate client helper modules and avoid serving raw `.py` files directly. On Vercel/Node, `/api/seal` blocks direct `/logic.py` downloads (`403`) and seals on fetch; on GitHub Pages/Netlify Git, auto-seal workflows strip raw `.py` on push; for static drag-and-drop zip hosts, pack with the [**No-CLI Browser Sealer**](/seal.html) (or `npm run seal -- page.html --strip`):
  ```html
  <py id="logic" sealed="logic.py"></py>
  <py>
    res = await logic.format_greeting("Ada")
    print(res)
  </py>
  ```
- **Remote Endpoint Mode (`<py secure="...">`)**: Keep real authentication checks, API keys, and server logic 100% off the browser and exchange JSON values only:
  ```html
  <py id="vault" secure="/api/secure"></py>
  <py>
    res = await vault.verify_promo(code="PYTML27")
  </py>
  ```
  *(Security boundary: Never place passwords, auth checks, or API keys inside un-passphrased client bundles — use `<py secure="...">` on a server endpoint, or require a user-entered PBKDF2 passphrase via `sealed(..., key=...)` that is not stored in HTML.)*

See [docs/SECURE_CODE.md](docs/SECURE_CODE.md) for examples.

### 3. Beat PyScript in Production (`<py fast>`, VFS `files="..."`, Two-Way `<py worker>`, `packages="..."`)
Switch to sub-second MicroPython boot with `<py fast>`, mount helper `.py` modules and datasets with zero TOML config files, stream live DOM/progress updates from background Web Workers (even without COOP/COEP headers, plus auto `SharedArrayBuffer` when isolated), and handle browser I/O:
```html
<py id="engine" worker packages="numpy" files="helpers.py, data.csv">
  import helpers, numpy as np
  def summarize(arr):
      progress(100, "Complete")
      say("Done!", to="status")
      return {"mean": float(np.mean(arr))}
</py>

<py fast>
  @engine.on("progress")
  def on_prog(p): say(f"{p['value']}% {p['label']}")
  stats = await engine.summarize([10, 20, 30])
  download("report.txt", str(stats))
</py>
```
Includes `await mount(*files)`, `await read_file(input)`, `download(filename, data)`, `params()`, `await copy_text(text)`, `await install("pyyaml")`, `ui.*` + `progress()` inside workers, and `@on_error`. See [docs/PRODUCTION_APPS.md](docs/PRODUCTION_APPS.md) and [`examples/production-app.html`](examples/production-app.html).

## Classic Numbered UI & HTML IDs

```html
<py1>

<btn1>1</btn1>
<btn2>2</btn2>
<txt1>

def show(e):
    print("You clicked a button")

btn1.on("click", show)

</py1>
```

## Packages

Pytml keeps the Pyodide package workflow, including `micropip`:

```python
import micropip
await micropip.install("numpy")

import numpy as np
print(np.mean([1, 2, 3]))
```

## Multiple Programs & Local Files

`<py1>`, `<py2>`, `<py3>`, and so on share state per identifier, while `<py isolated>` isolates a block's variables. Inline `<py>` and `<pyN>` blocks work directly on `file://` (see `local-file-test.html`).

## Features

- Zero config — one script tag (no `py-config` TOML files)
- Dual engine support: Full **Pyodide 314.0.7** + sub-second **MicroPython (`<py fast>`)**
- Multi-file VFS mounting via `files="..."` or `await mount(...)`
- Two-way `<py worker>` UI/progress streaming without required COOP/COEP headers (plus auto `SharedArrayBuffer` when `crossOriginIsolated`)
- Beginner-friendly `@on`, `@every`, `say()`, `ask()`, `save()`/`load()`
- Numbered and named inline UI controls (`<btn>`, `<txt>`, `<num>`, `<slider>`, `<out>`, `<box>`)
- Zero-server encrypted `.pysec` bundles (`<py sealed="...">`) & remote secure bridge (`<py secure="...">`)
- Game Kit (`pytml.game`): Canvas, loop, keyboard, gamepad, audio, sprites, high scores
- Declarative packages via `packages="..."`, `await install(...)`, or `micropip` (NumPy, pandas, Matplotlib)
- Privacy-first client-side execution

## Links

Official Website → https://pytml.js.org/

Demos → https://pytml.js.org/demo.html

GitHub → https://github.com/NodeX-AR/Pytml

## License

Pytml is open-source under the Apache 2.0 License.

## Support

**If you find Pytml useful, consider giving it a star on GitHub!**

## Security Note:
Pytml defaults to using `element.text`, which uses the browser's `textContent` API (safe against XSS). If you use `element.html`, sanitize untrusted user input first with `pytml.escape()`.
