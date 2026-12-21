<div align="center">

# Pytml

### The zero-server Python web layer.

Drop one `<script>` tag. Write Python directly in HTML. Ship a single static file — **no backend, no build step, no TOML config.**

**English** · [日本語](README_ja.md) · [Deutsch](README_de.md) · [简体中文](README_zh.md)

[![Website](https://img.shields.io/badge/Website-pytml.js.org-3b82f6?style=for-the-badge&logo=google-chrome&logoColor=white)](https://pytml.js.org/)
[![GitHub stars](https://img.shields.io/github/stars/NodeX-AR/Pytml?style=for-the-badge&logo=github&color=eab308)](https://github.com/NodeX-AR/Pytml)
[![License](https://img.shields.io/github/license/NodeX-AR/Pytml?style=for-the-badge)](LICENSE)
[![OpenSSF Best Practices](https://img.shields.io/badge/OpenSSF-Best%20Practices-0f766e?style=for-the-badge)](https://www.bestpractices.dev/projects/15994/badge)
[![Wikidata](https://img.shields.io/badge/Wikidata-Q140185675-006699?style=for-the-badge&logo=wikidata&logoColor=white)](https://www.wikidata.org/wiki/Q140185675)

> Official **Pyodide Related Project** · Featured in **[Python Weekly #772](https://www.pythonweekly.com/p/python-weekly-issue-772-november-19-2026)**

![Pytml running Python in the browser](snake.gif)

**[Live Demos](https://pytml.js.org/demo.html)** · **[Docs](docs/README.md)** · **[llms.txt (AI Cheatsheet)](llms.txt)** · **[Star the repo](https://github.com/NodeX-AR/Pytml)**

</div>

---

## Your first Python web app in 12 lines

No virtual environment. No `pip install`. No `py-config.toml`. Just save this as `index.html` and open it:

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <script src="https://pytml.js.org/pytml.min.js"></script>
</head>
<body>
  <py>
    <txt id="name">Your name</txt>
    <btn id="go">Say Hi</btn>
    <out id="msg"></out>

    @on(go)
    def greet():
        say(f"Hey {name.value.strip() or 'dev'} — zero server!", to=msg)
  </py>
</body>
</html>
```

That's it. Indentation inside HTML is auto-dedented, HTML IDs are auto-bound as Python variables, and inline tags render as real accessible DOM elements.

---

## Why Pytml instead of PyScript or Flask?

| | **Pytml 2.7** | **PyScript** | **Flask / Streamlit** |
| :--- | :--- | :--- | :--- |
| **Setup** | 1 `<script>` tag | `<script>` + `<py-config>` TOML | Server + Python env + hosting |
| **Bridge size** | ~47 KB gzipped (~172 KB min) | Larger runtime & config layer | Requires backend process |
| **Dual engines** | Pyodide 314.0.7 + instant `<py fast>` MicroPython 1.26.0 | Configurable runtimes | Server CPython |
| **Web Workers** | Two-way `<py worker>` with `progress()` & `ui.*` (no COOP/COEP required) | Requires manual worker wiring / headers | N/A |
| **Hosting** | Any static host, GitHub Pages, or local `file://` | Static host | Paid/always-on server |
| **Data privacy** | User files never leave the browser | Client-side | Uploaded to server |
| **AI / Vibe coding** | Built-in [`llms.txt`](llms.txt) + [`llms-full.txt`](llms-full.txt) | Often mixed with old 2022 syntax | Standard |

---

## What you can build with Pytml 2.7

### 1. Zero-boilerplate UI, events, timers & persistence
```html
<py>
  <num id="bill" value="50"></num>
  <slider id="tip" value="18" min="0" max="35"></slider>
  <out id="total">Slide to calculate</out>

  @on(tip)
  def update():
      amount = bill.num * (1 + tip.num / 100)
      save("last_tip", tip.num)
      say(f"Total with {tip.num}% tip: ${amount:.2f}", to=total)
</py>
```
Includes `@on`, `@every(sec)`, `@after(sec)`, `say()`, `ask()`, `save()` / `load()` / `forget()`, `el.num`, `el.show()` / `.hide()` / `.toggle()`, `el.css(...)`, `fetch_json()`, and `post_json()`. Classic v2.6 numbered tags (`<py1>`, `<btn1>`) remain 100% compatible.

### 2. Instant UI (`<py fast>`) + Background Python (`<py worker>`)
Boot lightweight UIs in sub-second **MicroPython 1.26.0**, and offload NumPy, pandas, or CSV parsing to a two-way **Pyodide 314.0.7** Web Worker — no COOP/COEP headers required (with automatic `SharedArrayBuffer` upgrade when isolated):

```html
<py id="engine" worker packages="numpy" files="helpers.py, data.csv">
  import helpers, numpy as np

  def summarize(values):
      progress(100, "Complete")
      say("Done!", to="status")
      return {"mean": float(np.mean(values))}
</py>

<py fast>
  @engine.on("progress")
  def on_prog(p):
      say(f"{p['value']}% — {p['label']}", to="status")

  stats = await engine.summarize([10, 20, 30])
</py>
```

### 3. Privacy-first browser file I/O
Build client-side CSV, JSON, and analytics tools where user files never touch a server:
```python
info = await read_file(csv_input)                # reads <input type="file">
download("report.csv", summary, "text/csv")      # triggers browser download
q = params()                                     # reads ?query=params
await copy_text(summary)                         # copies to clipboard

@on_error
def recover(msg):
    say(f"Recovered: {msg}", to=status)
```

### 4. Optional add-ons when you need them
- **2D Game Kit (`from pytml import ...`)** — lazy-compiled only when imported: `Canvas`, `@loop`, `keys`, `gamepad`, `controls`, touch `dpad` / `joystick`, `SpriteSheet`, `Animation`, Web Audio `sfx`, `Vec2` / `Rect`, and `HighScores`. → [Game Kit Docs](docs/GAME_KIT.md)
- **Isolated Client Modules (`<py sealed="logic.py">`)** — package external helper modules into `.pysec` bundles (with optional user-entered PBKDF2 passphrase locking). → [No-CLI Sealer](/seal.html)
- **Remote Server Bridge (`<py secure="/api/secure">`)** — call real backend endpoints for API keys, auth, and secrets over JSON. → [Secure Code Docs](docs/SECURE_CODE.md)

---

## Using Pytml with AI Coding Tools (Cursor, Claude, ChatGPT, Gemini)

Pytml ships an official LLM index so AI assistants generate **valid Pytml 2.7.0 syntax** instead of confusing it with PyScript:

- Compact index: [`llms.txt`](llms.txt) (`https://pytml.js.org/llms.txt`)
- Full single-page syntax cheatsheet: [`llms-full.txt`](llms-full.txt) (`https://pytml.js.org/llms-full.txt`)

**Copy-paste prompt for vibe coding:**
> Build this as a single self-contained HTML file using Pytml 2.7 (not PyScript). Follow `https://pytml.js.org/llms-full.txt` strictly.

---

## Where Pytml shines

- **Teachers & students** — hand out one interactive `.html` worksheet that runs offline with zero setup.
- **Data & ops tools** — share CSV cleaners, calculators, and reports as one static link instead of maintaining a server.
- **Hackathons & prototypes** — go from idea to deployed browser app on GitHub Pages in 2 minutes.
- **Indie browser games** — ship a playable canvas + audio + gamepad game as a single HTML file.

---

## Documentation & Links

| Resource | Link |
| :--- | :--- |
| Beginner Guide | [docs/BEGINNER_GUIDE.md](docs/BEGINNER_GUIDE.md) |
| Production Web Apps | [docs/PRODUCTION_APPS.md](docs/PRODUCTION_APPS.md) |
| Game Kit Reference | [docs/GAME_KIT.md](docs/GAME_KIT.md) |
| Secure Code & Bundling | [docs/SECURE_CODE.md](docs/SECURE_CODE.md) |
| API Reference | [docs/README.md](docs/README.md) |
| Live Demos | [pytml.js.org/demo.html](https://pytml.js.org/demo.html) |
| AI Reference | [llms.txt](llms.txt) · [llms-full.txt](llms-full.txt) |

---

## Security Boundary

- DOM writes default to `element.text` (`textContent`, safe against XSS). If you write to `element.html`, sanitize untrusted input with `escape()` first.
- Anything shipped to a browser without a user-entered passphrase is inspectable by the visitor. Always keep real API keys, passwords, and authoritative auth checks on a server behind `<py secure="/api/...">`.

## License & Support

Open source under the **Apache 2.0 License**.

<div align="center">

If Pytml saved you a server or made Python on the web feel fun again, **[give it a star on GitHub](https://github.com/NodeX-AR/Pytml)** — it helps more developers discover it.

</div>
