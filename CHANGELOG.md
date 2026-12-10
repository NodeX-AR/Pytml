# Pytml 2.6.0

- Keeps Pyodide `314.0.7` as the runtime.
- Injects the `pytml` helper module at startup.
- Embeds `pytml.game` (Game Kit) and compiles it lazily on first use.
- Updates multilingual READMEs and the main website copy for the 2.6 release.

Changelog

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
