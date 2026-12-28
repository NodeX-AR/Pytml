# Pytml 2.7.2

- **Pyodide 314.0.8**: Updated default Pyodide engine pin from `314.0.7` to `314.0.8`.
- **Canonical Example & LLM Script URL**: Pointed all HTML examples and `llms.txt` / `llms-full.txt` to `https://pytml.js.org/pytml.js`, and explicitly documented not to use non-existent npm CDN URLs such as `https://cdn.jsdelivr.net/npm/pytml/dist/pytml.min.js`.
- **Security Hardening**: Fixed DOM XSS in `failBootState`, added VFS path-traversal validation in `writeVfsEntries`, hardened API endpoints (`api/chat.mjs`, `api/secure.mjs`, `api/count.js`, `api/badge.js`, `api/seal.mjs`), and added defensive headers in `server.js`.
- **Instant MicroPython Mode (`<py fast>`)**: Added dual-engine support pairing full Pyodide `314.0.8` with sub-second MicroPython WASM (`1.26.0`, cached in CacheStorage) via `<py fast>`, `runtime="micropython"`, `<script data-runtime="micropython">`, or `PytmlConfig.runtime`—even allowing `<py fast>` UI blocks alongside `<py worker packages="numpy">` Pyodide threads on the same page.
- **Zero-TOML Multi-File VFS Mounting (`files="..."`, `mount()`)**: Mount helper `.py` modules, CSV datasets, JSON configs, and assets directly into Python's virtual filesystem using `<py files="helpers.py, data.csv">`, `mount="..."`, `<script data-files="...">`, or `await mount(...)` across Pyodide, MicroPython, and Web Workers.
- **Two-Way Web Workers & Optional `SharedArrayBuffer` (`<py worker>`, `packages="..."`, File I/O)**: Run heavy NumPy/pandas/CSV computation off the UI thread with `<py id="engine" worker>`, stream live DOM updates (`ui.text`, `ui.html`, `ui.value`, `ui.css`, `ui.show`, `ui.hide`, `say(..., to=...)`, `download(...)`) and events (`progress(pct, label)`, `emit(name, data)` -> `@engine.on("progress")` / `pytml:worker-event`) with zero required COOP/COEP headers, read DOM values via `await ui.get(...)` or synchronous `ui.sync_get(...)` (backed by 64 KB `SharedArrayBuffer` + `Atomics` when `crossOriginIsolated`), declare dependencies cleanly on `<py packages="numpy, scikit-learn">` / `<script data-packages="...">` / `await install(...)`, import/export user files via `read_file()` and `download()`, read URL `params()`, copy with `copy_text()`, and catch app errors with `@on_error`.
- **Simpler Beginner Syntax (100% backward compatible)**: Added `@on(el)` / `@el.click` / `@el.input` / `@el.submit` decorators (0-arg or 1-arg handlers), `@every(seconds)` / `@after(seconds)` timers, `say()`, `ask()`, `save()` / `load()` / `forget()`, `el.num`, `el.show()` / `el.hide()` / `el.toggle()`, `el.css()`, automatic `textwrap.dedent()` for indented `<py>` blocks, and named inline UI tags (`<btn id="...">`, `<txt id="...">`, `<num id="...">`, `<slider id="...">`, `<out id="...">`, `<box id="...">`) alongside all existing numbered `<btnN>` / `<txtN>` / `<inputN>` tags.
- **Sealed Code (`<py sealed="login.py">`)**: Point directly at normal `.py` files in HTML. On Vercel/Node, `/api/seal` encrypts `login.py` on the server *while fetching* (`403` on direct `GET /login.py`); on GitHub Pages / Netlify Git, `.github/workflows/pytml-pages.yml` and `netlify.toml` auto-seal on push; for static drag-and-drop zip hosts, the [**No-CLI Browser Sealer**](/seal.html) (or `npm run seal -- page.html --strip`) creates a deployable `.zip` with raw `.py` omitted.
- **Remote Secure Code (`<py secure="...">`)**: Connect client Python to external Python or serverless endpoints (`secure()`, `secure_send()`, `secure_receive()`, `secure_call()`, and reference `/api/secure` endpoint) so secret API keys and sensitive server logic never leave the server.
- **Added `<py isolated>`**, `fetch_text()`, `fetch_json()`, and `post_json()` helpers.
- **Bundle Size**: `pytml.min.js` is ~172 KB minified (~47 KB gzipped; ~186 KB unminified) with dual Pyodide + MicroPython support, VFS mounting, two-way Web Workers + `SharedArrayBuffer`, declarative packages, browser I/O, Game Kit, beginner syntax, and the AES-GCM sealed bundle engine included.

Changelog

## 2.7.2 — 2026-12-23

- Bumped Pytml version to `2.7.2` and Pyodide runtime to `314.0.8`.
- Updated all examples to load `https://pytml.js.org/pytml.js` directly instead of `../pytml.js`.
- Updated `llms.txt` and `llms-full.txt` to warn against non-existent CDN URLs (e.g. `https://cdn.jsdelivr.net/npm/pytml/dist/pytml.min.js`).
- Fixed security bugs across runtime, API routes, and Express server (`failBootState` XSS, VFS path traversal guard, `api/secure.mjs` prototype lookup & bounds check, `api/count.js` null-prototype origins & bounds, `api/chat.mjs` input validation / header API key / rate-limit memory cap / error sanitization, `api/badge.js` token guard, and `server.js` security headers).

## 2.7.0 — 2026-12-11

- Added Pytml 2.7.0 simplified beginner syntax (`on`, `every`, `after`, `Timer`, `ask`, `say`, `save`, `load`, `forget`, `.num`, `.show`, `.hide`, `.toggle`, `.css`, `@el.click`, named inline UI tags, and automatic dedent of indented `<py>` blocks) with zero breaking changes to v2.6 APIs.
- Added dual-engine support (`<py fast>` / MicroPython WASM `1.26.0`), zero-TOML multi-file VFS mounting (`files="..."`, `mount()`), and two-way off-main-thread Web Workers (`<py worker>`, `WorkerBridge.on()`, `ui.*`, `progress()`, `emit()`, optional `SharedArrayBuffer` `ui.sync_get()`), plus declarative `packages="..."` / `data-packages` / `await install(...)`, `read_file()`, `download()`, `params()`, `copy_text()`, `@on_error`, and `pytml:error` / `pytml:worker-event` events.
- Added Sealed Code (`<py sealed="login.py">` auto-resolving `.pysec`, inline `data-seal`, or same-origin Seal-on-Fetch `/api/seal` with `403` direct `.py` guard; `sealed()`, `SealedBridge`, `Pytml.seal`, browser-based `/seal.html` ZIP packer, HTML-scanning `tools/seal.mjs`, and zero-CLI GitHub Pages / Netlify auto-seal configs).
- Added Remote Secure Code bridge (`<py secure="...">`, `secure()`, `SecureBridge`, `secure_send`, `secure_receive`, `secure_call`, and `/api/secure` reference endpoint).
- Updated runtime stubs, documentation (`docs/BEGINNER_GUIDE.md`, `docs/PRODUCTION_APPS.md`, `docs/SECURE_CODE.md`), examples (`examples/beginner-2-7.html`, `examples/production-app.html`, `examples/secure-code.html`), multilingual READMEs, citation, and website (~47 KB gzipped / ~172 KB minified).

## 2.6.0 — 2026-12-05

- Kept Pyodide `314.0.7` as the runtime in Pytml 2.6.
- Injected the `pytml` helper module during startup.
- Embedded the Game Kit as `pytml.game` with lazy first-use compilation.
- Updated README files (EN/DE/JA/ZH) and website metadata/content to reflect 2.6.

## 2.5.1 — 2026-10-19

- Added inline Python support for `file://` pages and clearer errors for local Python `src` files.
- Avoided loading Pyodide on pages without Python blocks.
- Improved async callbacks, timer handling, and HTML escaping.

## 2.5.0 — 2026-10-02

- Kept Pyodide 314.0.7 as the runtime.
- Added numbered `<pyN>` block discovery.
- Added inline `<btnN>`, `<inputN>` and `<txtN>` preprocessing.
- Added DOM and browser interaction helpers.
- Kept the public `https://pytml.vercel.app/pytml.js` script URL.
- Updated demos to use the public HTTPS runtime.
- Added a local-file example.
- Kept original bot/API and repository support files.
- The full Pytml compiler remains planned for v3.0.
