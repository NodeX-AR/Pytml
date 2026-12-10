# Pytml 2.7.0 API Reference

When Python loads, Pytml injects the `pytml` module (using full Pyodide or instant MicroPython `<py fast>`), auto-binds DOM elements by `id`, and exposes beginner-friendly & production globals (`on`, `every`, `after`, `say`, `ask`, `save`, `load`, `forget`, `install`, `mount`, `download`, `read_file`, `params`, `copy_text`, `on_error`, `secure`, `sealed`, `get`, `sleep`, `fetch_json`, `post_json`).

## Guides

- [Beginner Syntax Guide (2.7.0)](BEGINNER_GUIDE.md) — `@on`, `@every`, `@after`, `say()`, `ask()`, `save()`/`load()`, `.num`, `.css()`, and named inline tags
- [Production Web Apps Guide](PRODUCTION_APPS.md) — `<py fast>` MicroPython, two-way `<py worker>` UI/events & `SharedArrayBuffer`, VFS `files="..."`/`mount()`, `packages="..."`, `read_file()`, `download()`, `params()`, and `@on_error`
- [Secure Code & Sealed Python](SECURE_CODE.md) — `<py sealed="login.py">`, live `/api/seal`, and `<py secure="...">`
- [Game Kit Documentation](GAME_KIT.md) — Canvas, loops, keyboard, gamepad, audio, sprites, and high scores

## Core Helpers

- `on(target, event=None, callback=None)` — decorator or function to bind click/input/submit handlers without boilerplate.
- `every(seconds)` / `after(seconds)` — timer decorators returning a `Timer` with `.stop()`.
- `say(*args, to=None)` — print to output or directly update `to.text`.
- `ask(prompt="")` — beginner alias for browser `input()`.
- `save(key, value)` / `load(key, default=None)` / `forget(key)` — JSON-friendly `localStorage` helpers.
- `await install(*packages)` / `packages="..."` — install Pyodide or PyPI packages without a config file.
- `await mount(*files)` / `files="..."` — mount helper `.py` modules, datasets, or configs directly into Python's VFS (works in Pyodide, `<py fast>`, and `<py worker>`).
- `await read_file(input)` / `download(filename, data)` / `params()` / `await copy_text(text)` / `@on_error` — zero-boilerplate browser app I/O.
- `secure(endpoint, token=None)` / `sealed(url_or_json, key="")` / `<py worker>` — exchange values with remote endpoints, encrypted `.pysec` bundles, or two-way Web Workers (`@engine.on("progress")`, `ui.*`, `progress()`, auto `SharedArrayBuffer` when `crossOriginIsolated`).
- `get(id)` / `query(selector)` / `query_all(selector)` — DOM element wrappers with `.text`, `.value`, `.num`, `.html`, `.show()`, `.hide()`, `.toggle()`, `.css()`, and `.on()`.
- `joystick(id)` — touch-enabled virtual joystick exposing `joystick_x`, `joystick_y`, `magnitude`, `angle`.
- `escape(text)` — HTML-escapes untrusted text before using `element.html`.

## DOM Bindings

Any HTML element with a valid `id` (e.g., `<button id="submit">`) automatically becomes available as a Python variable (`submit`). Inline tags `<btn>`, `<txt>`, `<num>`, `<slider>`, `<out>`, `<box>` (and numbered `<btn1>`, `<input1>`, `<txt1>`) inside `<py>` / `<pyN>` are converted into real DOM elements automatically.
