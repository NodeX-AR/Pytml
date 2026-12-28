/*
 * Pytml 2.7.2
 * Python + HTML, powered by Pyodide.
 *
 * Pytml 2.7.2 introduces a much simpler beginner syntax (@on, @btn.click,
 * @every/@after, save/load, say, ask, .num/.css/.show/.hide, named inline UI
 * tags <btn>/<txt>/<out>/<num>/<slider>/<box>) while preserving 100% of
 * existing APIs, plus the Secure Code option (secure() / <py secure="...">)
 * so external Python code can send and receive data/values without disclosing
 * the external code.
 * The full document/language compiler remains planned for v3.0.
 */
(function (global) {
  'use strict';

  const VERSION = '2.7.2';
  const PYODIDE_VERSION = '314.0.8';
  const PYODIDE_INDEX = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;
  const PYODIDE_SCRIPT = `${PYODIDE_INDEX}pyodide.js`;
  const MICROPYTHON_VERSION = '1.26.0';
  const MICROPYTHON_INDEX = `https://cdn.jsdelivr.net/npm/@micropython/micropython-webassembly-pyscript@${MICROPYTHON_VERSION}/`;
  const MICROPYTHON_URL = `${MICROPYTHON_INDEX}micropython.mjs`;
  // file:// is supported for inline Python. Pyodide/MicroPython WASM load from HTTPS CDN.
  const IS_FILE_PROTOCOL = typeof location !== 'undefined' && location.protocol === 'file:';
  const PY_BLOCK = /^py(?:\d+)?$/i;


  // --- Configuration -------------------------------------------------------
  // Read from window.PytmlConfig (set before the script tag) and from data-*
  // attributes on the <script> tag itself:
  //   <script src="pytml.js" data-runtime="micropython" data-files="utils.py" data-preload></script>
  const SCRIPT_TAG = (typeof document !== 'undefined' && document.currentScript) || null;
  const FALSE_WORDS = ['off', 'false', '0', 'no', 'none'];

  function parsePackageList(input) {
    if (!input) return [];
    const list = Array.isArray(input) ? input : String(input).split(/[\s,;]+/);
    return [...new Set(list.map((s) => String(s).trim()).filter(Boolean))];
  }

  function parseFileSpecs(input) {
    if (!input) return [];
    let raw = input;
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (!trimmed) return [];
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        try { raw = JSON.parse(trimmed); } catch (_) {}
      }
    }
    const specs = [];
    const pushSpec = (target, url) => {
      let t = String(target || '').trim().replace(/^\.\//, '');
      const u = String(url || target || '').trim();
      if (/^https?:\/\//i.test(t) && t === u) {
        try { t = new URL(t).pathname.replace(/^\/+/, ''); } catch (_) {}
      }
      if (t && u) specs.push({ target: t, url: u });
    };
    if (Array.isArray(raw)) {
      for (const item of raw) {
        if (typeof item === 'string') {
          const arrow = item.match(/^(.+?)\s*->\s*(.+)$/);
          if (arrow) pushSpec(arrow[1], arrow[2]);
          else pushSpec(item, item);
        } else if (item && typeof item === 'object') {
          if (typeof item.target === 'string' && typeof item.url === 'string' && Object.keys(item).length <= 2) {
            pushSpec(item.target, item.url);
          } else {
            for (const [k, v] of Object.entries(item)) pushSpec(k, v);
          }
        }
      }
    } else if (raw && typeof raw === 'object') {
      if (typeof raw.target === 'string' && typeof raw.url === 'string' && Object.keys(raw).length <= 2) {
        pushSpec(raw.target, raw.url);
      } else {
        for (const [k, v] of Object.entries(raw)) pushSpec(k, v);
      }
    } else {
      for (const part of String(raw).split(/[,;\n]+/)) {
        const s = part.trim();
        if (!s) continue;
        const arrow = s.match(/^(.+?)\s*->\s*(.+)$/);
        if (arrow) pushSpec(arrow[1], arrow[2]);
        else pushSpec(s, s);
      }
    }
    const dedup = new Map();
    for (const sp of specs) dedup.set(sp.target, sp);
    return Array.from(dedup.values());
  }

  function normalizeRuntimeName(val) {
    const v = String(val || '').trim().toLowerCase();
    if (v === 'micropython' || v === 'mpy' || v === 'fast') return 'micropython';
    if (v === 'pyodide' || v === 'cpython' || v === 'full') return 'pyodide';
    return 'auto';
  }

  function readConfig() {
    const cfg = Object.assign({}, (global.PytmlConfig && typeof global.PytmlConfig === 'object') ? global.PytmlConfig : {});
    for (const key of ['cache', 'persist', 'preload']) {
      // Accept true/false as well as 'off', 'false', '0', 'no' written as strings.
      if (typeof cfg[key] === 'string') cfg[key] = !FALSE_WORDS.includes(cfg[key].trim().toLowerCase());
    }
    if (cfg.packages) cfg.packages = parsePackageList(cfg.packages);
    if (cfg.files) cfg.files = parseFileSpecs(cfg.files);
    if (cfg.runtime) cfg.runtime = normalizeRuntimeName(cfg.runtime);
    if (SCRIPT_TAG && SCRIPT_TAG.hasAttribute) {
      const flag = (name) => {
        if (!SCRIPT_TAG.hasAttribute(name)) return undefined;
        return !FALSE_WORDS.includes(String(SCRIPT_TAG.getAttribute(name)).trim().toLowerCase());
      };
      for (const key of ['cache', 'persist', 'preload']) {
        const value = flag(`data-${key}`);
        if (value !== undefined) cfg[key] = value;
      }
      if (SCRIPT_TAG.hasAttribute('data-packages')) {
        cfg.packages = parsePackageList(SCRIPT_TAG.getAttribute('data-packages'));
      }
      if (SCRIPT_TAG.hasAttribute('data-files')) {
        cfg.files = parseFileSpecs(SCRIPT_TAG.getAttribute('data-files'));
      }
      if (SCRIPT_TAG.hasAttribute('data-runtime')) {
        cfg.runtime = normalizeRuntimeName(SCRIPT_TAG.getAttribute('data-runtime'));
      }
    }
    return cfg;
  }
  const CONFIG = readConfig();

  // --- Persistent Pyodide cache ---------------------------------------------
  // Pyodide's big files (pyodide.asm.wasm, python_stdlib.zip, pyodide-lock.json
  // and package wheels such as NumPy) are stored in the browser's Cache Storage
  // the first time a page loads them, then served from disk afterwards.
  //
  // Browsers partition all storage and HTTP caches by top-level site, so a copy
  // cached for site A can never be reused by site B. This cache therefore works
  // per site: every page and every return visit on the same origin is instant
  // after the first load. (Cookies are limited to ~4 KB and cannot hold Pyodide.)
  const CACHE_PREFIX = 'pytml-pyodide-';
  const CACHE_NAME = `${CACHE_PREFIX}${PYODIDE_VERSION}`;
  const CORE_FILES = ['pyodide-lock.json', 'python_stdlib.zip', 'pyodide.asm.wasm'];
  const cacheStats = { hits: 0, misses: 0, stored: 0, errors: 0 };
  const pendingPuts = new Set();
  let _cachePrefixes = [];
  let _fetchPatched = false;
  let _cacheDisabled = false;

  function cacheSupported() {
    try {
      return typeof caches !== 'undefined' && typeof caches.open === 'function' && typeof Response !== 'undefined';
    } catch (_) { return false; }
  }

  async function openPyodideCache() {
    if (_cacheDisabled || !cacheSupported()) return null;
    try { return await caches.open(CACHE_NAME); }
    catch (_) { _cacheDisabled = true; return null; } // file://, sandboxed iframes, private modes
  }

  function requestInfo(input, init) {
    try {
      const url = typeof input === 'string' ? input : (input && input.href) || (input && input.url) || '';
      const method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
      let ranged = false;
      const headers = (init && init.headers) || (input && input.headers);
      if (headers) {
        ranged = typeof headers.has === 'function' ? headers.has('range')
          : Object.keys(headers).some((k) => k.toLowerCase() === 'range');
      }
      return { url: String(url), method, ranged };
    } catch (_) { return { url: '', method: '', ranged: true }; }
  }

  function installPyodideCache(indexURL) {
    if (_cacheDisabled || !cacheSupported() || typeof global.fetch !== 'function') return false;
    for (const prefix of [indexURL, PYODIDE_INDEX, MICROPYTHON_INDEX]) if (prefix && !_cachePrefixes.includes(prefix)) _cachePrefixes.push(prefix);
    if (_fetchPatched) return true;
    _fetchPatched = true;
    const nativeFetch = global.fetch.bind(global);

    global.fetch = async function pytmlCachedFetch(input, init) {
      const { url, method, ranged } = requestInfo(input, init);
      // Only versioned Pyodide assets, never .mjs/.js loader scripts (those are
      // loaded by import()/<script> and cannot be served from here anyway).
      const eligible = method === 'GET' && !ranged && url && !/\.(mjs|js)(\?|$)/.test(url)
        && _cachePrefixes.some((prefix) => url.startsWith(prefix));
      if (!eligible) return nativeFetch(input, init);

      const cache = await openPyodideCache();
      if (!cache) return nativeFetch(input, init);

      try {
        const hit = await cache.match(url);
        if (hit) { cacheStats.hits++; return hit; }
      } catch (_) { cacheStats.errors++; }

      cacheStats.misses++;
      // The same init (including `integrity`) goes to the network, so a file is
      // only stored after the browser has verified it.
      const response = await nativeFetch(input, init);
      if (response && response.ok && response.status === 200 && response.type !== 'opaque') {
        let copy = null;
        try { copy = response.clone(); } catch (_) {}
        if (copy) {
          const pending = cache.put(url, copy).then(() => { cacheStats.stored++; }).catch(() => { cacheStats.errors++; });
          pendingPuts.add(pending);
          pending.then(() => pendingPuts.delete(pending));
        }
      }
      return response;
    };
    return true;
  }

  async function dropOldCaches() {
    if (!cacheSupported() || typeof caches.keys !== 'function') return;
    try {
      for (const name of await caches.keys()) {
        if (name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME) await caches.delete(name);
      }
    } catch (_) {}
  }

  async function isCoreCached(indexURL) {
    const cache = await openPyodideCache();
    if (!cache) return false;
    try {
      for (const file of CORE_FILES) if (!(await cache.match(indexURL + file))) return false;
      return true;
    } catch (_) { return false; }
  }

  // Public cache controls: Pytml.cache.status() / clear() / preload() / persist()
  const PytmlCache = {
    name: CACHE_NAME,
    get supported() { return cacheSupported() && !_cacheDisabled; },
    get stats() { return Object.assign({}, cacheStats); },
    async status() {
      const out = { supported: this.supported, name: CACHE_NAME, pyodideVersion: PYODIDE_VERSION, ready: false, entries: [], persisted: null, usage: null, quota: null };
      if (!out.supported) return out;
      const cache = await openPyodideCache();
      if (cache) {
        try { out.entries = (await cache.keys()).map((req) => req.url); } catch (_) {}
        out.ready = CORE_FILES.every((file) => out.entries.some((url) => url.endsWith(file)));
      }
      try { out.persisted = await navigator.storage.persisted(); } catch (_) {}
      try { const est = await navigator.storage.estimate(); out.usage = est.usage; out.quota = est.quota; } catch (_) {}
      return out;
    },
    async clear() {
      if (!cacheSupported()) return false;
      try {
        let removed = false;
        for (const name of await caches.keys()) if (name.startsWith(CACHE_PREFIX)) removed = (await caches.delete(name)) || removed;
        return removed;
      } catch (_) { return false; }
    },
    // Ask the browser not to evict the cache under storage pressure.
    // Firefox may show a permission prompt, so this is opt-in.
    async persist() {
      try { return !!(await navigator.storage.persist()); } catch (_) { return false; }
    },
    // Download Pyodide's core files in the background without starting Python.
    // Put <script src="pytml.js" data-preload> on a landing page and the next
    // page with Python starts instantly.
    async preload(indexURL = PYODIDE_INDEX) {
      if (!installPyodideCache(indexURL)) return false;
      try {
        for (const file of CORE_FILES) {
          const response = await global.fetch(indexURL + file);
          if (!response.ok) return false;
          await response.arrayBuffer();
        }
        // Warm the normal HTTP cache for the loader scripts too (best effort).
        for (const file of ['pyodide.js', 'pyodide.mjs', 'pyodide.asm.mjs']) fetch(indexURL + file, { mode: 'cors' }).catch(() => {});
        await Promise.all(Array.from(pendingPuts));
        return true;
      } catch (_) { return false; }
    }
  };

  // --- Network helpers. Pyodide is loaded only when a Python block is present. ---
  let _pyodideScriptPromise = null;

  function preconnect() {
    for (const [rel, href] of [
      ['preconnect', 'https://cdn.jsdelivr.net'],
      ['dns-prefetch', 'https://cdn.jsdelivr.net'],
    ]) {
      const link = document.createElement('link');
      link.rel = rel;
      link.href = href;
      if (rel === 'preconnect') link.crossOrigin = 'anonymous';
      document.head.appendChild(link);
    }
  }

  function preloadPyodideScript() {
    if (_pyodideScriptPromise) return _pyodideScriptPromise;
    _pyodideScriptPromise = new Promise((resolve, reject) => {
      if (typeof global.loadPyodide === 'function') return resolve();
      const existing = document.querySelector(`script[src="${PYODIDE_SCRIPT}"]`);
      if (existing) {
        existing.addEventListener('load', resolve, { once: true });
        existing.addEventListener('error', () => reject(new Error(`Failed to load ${PYODIDE_SCRIPT}`)), { once: true });
        return;
      }
      const script = document.createElement('script');
      script.src = PYODIDE_SCRIPT;
      script.async = true;
      script.crossOrigin = 'anonymous';
      script.onload = resolve;
      script.onerror = () => reject(new Error(`Failed to load ${PYODIDE_SCRIPT}`));
      document.head.appendChild(script);
    });
    return _pyodideScriptPromise;
  }

  // --- Boot lock: interactive elements are visible but inert until Python is ready ---
  function installBootState() {
    document.documentElement.classList.add('pytml-booting');
    const style = document.createElement('style');
    style.id = 'pytml-boot-style';
    style.textContent = `
      /* Page paints normally, but nothing is clickable until Python is up */
      html.pytml-booting button,
      html.pytml-booting input,
      html.pytml-booting select,
      html.pytml-booting textarea,
      html.pytml-booting a[href],
      html.pytml-booting [role="button"],
      html.pytml-booting [contenteditable="true"] {
        pointer-events: none !important;
        opacity: 0.5;
        cursor: not-allowed !important;
        user-select: none;
        transition: opacity 0.2s ease;
      }

      /* Small fixed pill at the top so users know why nothing is clickable */
      .pytml-boot-pill {
        position: fixed; top: 16px; left: 50%; transform: translateX(-50%);
        display: flex; align-items: center; gap: 8px;
        background: rgba(10,14,39,0.95); color: #c8cdda;
        border: 1px solid rgba(102,126,234,0.4);
        border-radius: 999px; padding: 8px 16px;
        font: 13px system-ui, -apple-system, sans-serif;
        z-index: 2147483647;
        box-shadow: 0 4px 20px rgba(0,0,0,0.35);
        backdrop-filter: blur(6px);
      }
      .pytml-boot-pill.pytml-boot-error {
        border-color: rgba(255,80,120,0.5);
        color: #ff8aa8;
      }
      .pytml-boot-spinner {
        width: 14px; height: 14px; flex: 0 0 14px;
        border-radius: 50%;
        border: 2px solid rgba(102,126,234,0.25);
        border-top-color: #3b82f6;
        animation: pytml-spin 0.8s linear infinite;
      }
      @keyframes pytml-spin { to { transform: rotate(360deg); } }
      @media (prefers-reduced-motion: reduce) { .pytml-boot-spinner { animation: none; } }
    `;
    (document.head || document.documentElement).appendChild(style);

    const mount = () => {
      if (document.querySelector('.pytml-boot-pill')) return;
      const pill = document.createElement('div');
      pill.className = 'pytml-boot-pill';
      pill.innerHTML = `<span class="pytml-boot-spinner"></span><span></span>`;
      pill.lastElementChild.textContent = _bootMessage;
      document.body.appendChild(pill);
    };
    if (document.body) mount();
    else document.addEventListener('DOMContentLoaded', mount, { once: true });
  }

  let _bootMessage = 'Loading Python…';
  function setBootMessage(message) {
    _bootMessage = message;
    document.querySelectorAll('.pytml-boot-pill:not(.pytml-boot-error)').forEach(el => {
      const label = el.lastElementChild;
      if (label) label.textContent = message;
    });
  }

  function clearBootState() {
    document.documentElement.classList.remove('pytml-booting');
    document.documentElement.classList.add('pytml-ready');
    document.querySelectorAll('.pytml-boot-pill').forEach(el => el.remove());
  }

  function failBootState(message) {
    document.documentElement.classList.remove('pytml-booting');
    document.querySelectorAll('.pytml-boot-pill').forEach(el => {
      el.classList.add('pytml-boot-error');
      const span = document.createElement('span');
      span.textContent = message == null || message === '' ? 'Python failed to load.' : String(message);
      el.replaceChildren(span);
    });
  }

  function pageHasPythonBlocks() {
    if (document.querySelector('script[type="text/python"]')) return true;
    return Array.from(document.querySelectorAll('*')).some((el) => {
      const tag = el.tagName?.toLowerCase?.() || '';
      return PY_BLOCK.test(tag);
    });
  }

  const DEFAULT_STYLE = `
    .pytml-output{box-sizing:border-box;background:#0a0e27;color:#e7e9ee;border:1px solid rgba(102,126,234,.28);border-radius:14px;padding:16px;margin:16px 0;font:14px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;max-height:420px;overflow:auto}
    .pytml-line{margin:4px 0;white-space:pre-wrap;overflow-wrap:anywhere}
    .pytml-error{color:#ff8aa8;background:rgba(255,80,120,.10);padding:8px 10px;border-radius:8px}
    .pytml-input-container{background:#11162f;border:1px solid rgba(102,126,234,.35);border-radius:12px;padding:14px;margin:14px 0}
    .pytml-input-prompt{font:600 14px system-ui,sans-serif;color:#f2d15b;margin-bottom:8px}
    .pytml-input-field{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:8px;border:1px solid rgba(255,255,255,.18);background:#090c1c;color:#fff;outline:none;margin-bottom:9px}
    .pytml-input-submit{border:0;border-radius:8px;padding:9px 14px;background:#3b82f6;color:#fff;font-weight:600;cursor:pointer}
    .pytml-joystick{position:relative;touch-action:none;user-select:none;-webkit-user-select:none;overflow:hidden}
    .pytml-joystick-knob{position:absolute;left:50%;top:50%;width:32%;aspect-ratio:1;border-radius:50%;transform:translate(-50%,-50%);background:currentColor;opacity:.78;pointer-events:none}
    [data-pytml-hidden]{display:none!important}
    .pytml-touch-button,.pytml-dpad{touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent}
    :where(.pytml-touch-button){display:flex;align-items:center;justify-content:center;width:72px;height:72px;border-radius:50%;background:rgba(255,255,255,.16);border:2px solid rgba(255,255,255,.45);color:#fff;font:700 18px system-ui,sans-serif;cursor:pointer;box-sizing:border-box}
    :where(.pytml-touch-button.pytml-down){background:rgba(255,255,255,.42);transform:scale(.94)}
    :where(.pytml-dpad){position:relative;display:grid;grid-template:repeat(3,1fr)/repeat(3,1fr);width:150px;height:150px;gap:4px;box-sizing:border-box}
    :where(.pytml-dpad-arrow){display:flex;align-items:center;justify-content:center;border-radius:12px;background:rgba(255,255,255,.16);border:2px solid rgba(255,255,255,.35);color:#fff;font:16px system-ui,sans-serif;pointer-events:none}
    :where(.pytml-dpad-arrow.pytml-down){background:rgba(255,255,255,.45)}
    :where(.pytml-out,.pytml-box){margin:8px 0;min-height:1.2em}
  `;

  // This is the Python-side DOM/runtime module injected into Pyodide at startup.
  // Pytml Game Kit (Python). Compiled lazily on first use.
  const GAME_MODULE = String.raw`"""Pytml Game Kit (new in 2.6).

Loaded lazily the first time you use any of its names, for example:

    from pytml import Canvas, loop, controls, sfx

Everything here is built on plain browser APIs, so games run on desktop and phones.
"""
import js
import asyncio
import json
import math
import time as _time
import pytml as _pytml
from pyodide.ffi import create_proxy, to_js
try:
    from pyodide.ffi import jsnull as _JSNULL
except ImportError:  # older Pyodide: JS null already arrives as None
    _JSNULL = None

__all__ = [
    "Vec2", "Rect", "clamp", "lerp", "sign", "distance", "approach", "rect_overlap", "circle_overlap",
    "Keyboard", "keys", "Gamepad", "gamepad", "connected_gamepads", "on_gamepad_connected", "on_gamepad_disconnected",
    "Controls", "controls", "Loop", "loop",
    "Canvas", "Image", "load_image", "load_images", "SpriteSheet", "Animation",
    "Sound", "SoundHandle", "load_sound", "Music", "music", "sfx", "beep", "audio",
    "save_game", "load_game", "delete_game", "HighScores",
    "fullscreen", "exit_fullscreen", "vibrate",
    "TouchButton", "touch_button", "DPad", "dpad",
]

_proxies = []          # keep event-listener proxies alive
_state = {"driven": False}


def _inst():
    return js.pytmlInstance


def _nil(value):
    """True for Python None and for a JS null/undefined that crossed into Python."""
    return value is None or (_JSNULL is not None and value is _JSNULL)


def _report(exc_text):
    try:
        _inst().addError(exc_text)
    except Exception:
        pass


def _safe(fn):
    """Wrap an event handler so a Python error is shown in the page instead of vanishing."""
    def handler(*args):
        try:
            return fn(*args)
        except Exception:
            import traceback
            _report(traceback.format_exc())
    return handler


def _listen(target, event, fn, options=None):
    proxy = create_proxy(_safe(fn))
    _proxies.append(proxy)
    if options is None:
        target.addEventListener(event, proxy)
    else:
        target.addEventListener(event, proxy, options)
    return proxy


def _element_of(target):
    """Accept an id/selector string, a pytml Element or a raw JS element."""
    if isinstance(target, str):
        return _inst().element(target).element
    if isinstance(target, _pytml.Element):
        return target._obj
    return target


# --------------------------------------------------------------------------
# Math and collisions
# --------------------------------------------------------------------------

def clamp(value, low, high):
    return low if value < low else high if value > high else value


def lerp(a, b, t):
    return a + (b - a) * t


def sign(value):
    return (value > 0) - (value < 0)


def distance(x1, y1, x2, y2):
    return math.hypot(x2 - x1, y2 - y1)


def approach(value, target, step):
    """Move value toward target by at most step (handy for acceleration and friction)."""
    if value < target:
        return min(value + step, target)
    return max(value - step, target)


def rect_overlap(ax, ay, aw, ah, bx, by, bw, bh):
    return ax < bx + bw and bx < ax + aw and ay < by + bh and by < ay + ah


def circle_overlap(x1, y1, r1, x2, y2, r2):
    return (x2 - x1) ** 2 + (y2 - y1) ** 2 <= (r1 + r2) ** 2


class Vec2:
    __slots__ = ("x", "y")

    def __init__(self, x=0.0, y=0.0):
        self.x = float(x)
        self.y = float(y)

    @classmethod
    def from_angle(cls, angle, length=1.0):
        return cls(math.cos(angle) * length, math.sin(angle) * length)

    def __iter__(self):
        yield self.x
        yield self.y

    def __repr__(self):
        return f"Vec2({self.x:g}, {self.y:g})"

    def __eq__(self, other):
        if isinstance(other, Vec2):
            return self.x == other.x and self.y == other.y
        return NotImplemented

    __hash__ = None

    def __add__(self, o):
        return Vec2(self.x + o[0], self.y + o[1])

    def __sub__(self, o):
        return Vec2(self.x - o[0], self.y - o[1])

    def __mul__(self, k):
        return Vec2(self.x * k, self.y * k)

    __rmul__ = __mul__

    def __truediv__(self, k):
        return Vec2(self.x / k, self.y / k)

    def __neg__(self):
        return Vec2(-self.x, -self.y)

    def __getitem__(self, i):
        return (self.x, self.y)[i]

    def copy(self):
        return Vec2(self.x, self.y)

    @property
    def length(self):
        return math.hypot(self.x, self.y)

    @property
    def length_sq(self):
        return self.x * self.x + self.y * self.y

    @property
    def angle(self):
        return math.atan2(self.y, self.x)

    def normalized(self):
        n = self.length
        return Vec2(0.0, 0.0) if n == 0 else Vec2(self.x / n, self.y / n)

    def dot(self, o):
        return self.x * o[0] + self.y * o[1]

    def distance_to(self, o):
        return math.hypot(o[0] - self.x, o[1] - self.y)

    def lerp(self, o, t):
        return Vec2(self.x + (o[0] - self.x) * t, self.y + (o[1] - self.y) * t)

    def rotate(self, angle):
        c, s = math.cos(angle), math.sin(angle)
        return Vec2(self.x * c - self.y * s, self.x * s + self.y * c)

    def clamp_length(self, max_length):
        n = self.length
        return self.copy() if n <= max_length or n == 0 else self * (max_length / n)


class Rect:
    """Axis-aligned rectangle with x, y (top-left), w and h."""
    __slots__ = ("x", "y", "w", "h")

    def __init__(self, x, y, w, h):
        self.x, self.y, self.w, self.h = x, y, w, h

    def __repr__(self):
        return f"Rect({self.x:g}, {self.y:g}, {self.w:g}, {self.h:g})"

    @property
    def left(self):
        return self.x

    @property
    def top(self):
        return self.y

    @property
    def right(self):
        return self.x + self.w

    @property
    def bottom(self):
        return self.y + self.h

    @property
    def centerx(self):
        return self.x + self.w / 2

    @property
    def centery(self):
        return self.y + self.h / 2

    @property
    def center(self):
        return (self.centerx, self.centery)

    @center.setter
    def center(self, value):
        self.x = value[0] - self.w / 2
        self.y = value[1] - self.h / 2

    def overlaps(self, other):
        return rect_overlap(self.x, self.y, self.w, self.h, other.x, other.y, other.w, other.h)

    def contains(self, px, py):
        return self.x <= px < self.x + self.w and self.y <= py < self.y + self.h

    def move(self, dx, dy):
        self.x += dx
        self.y += dy
        return self

    def copy(self):
        return Rect(self.x, self.y, self.w, self.h)

    def inflate(self, dx, dy):
        return Rect(self.x - dx, self.y - dy, self.w + 2 * dx, self.h + 2 * dy)


# --------------------------------------------------------------------------
# Keyboard
# --------------------------------------------------------------------------

_KEY_ALIASES = {
    "left": ("ArrowLeft",), "right": ("ArrowRight",), "up": ("ArrowUp",), "down": ("ArrowDown",),
    "space": ("Space",), "enter": ("Enter", "NumpadEnter"), "return": ("Enter", "NumpadEnter"),
    "escape": ("Escape",), "esc": ("Escape",), "tab": ("Tab",), "backspace": ("Backspace",),
    "shift": ("ShiftLeft", "ShiftRight"), "ctrl": ("ControlLeft", "ControlRight"),
    "control": ("ControlLeft", "ControlRight"), "alt": ("AltLeft", "AltRight"),
}
_SCROLL_KEYS = {"ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"}


def _key_codes(name):
    """Turn 'a', 'A', 'left', 'space' or an exact KeyboardEvent.code into a tuple of codes."""
    n = str(name)
    low = n.lower()
    if low in _KEY_ALIASES:
        return _KEY_ALIASES[low]
    if len(n) == 1:
        if n.isalpha():
            return ("Key" + n.upper(),)
        if n.isdigit():
            return ("Digit" + n,)
    return (n,)


def _is_editable(target):
    try:
        tag = getattr(target, "tagName", None)
        if tag is None:
            return False
        return str(tag).lower() in ("input", "textarea", "select") or bool(target.isContentEditable)
    except Exception:
        return False


class Keyboard:
    """Polling keyboard state, ideal inside a game loop.

    Keys are physical positions (KeyboardEvent.code), so WASD works on every layout.
    Names: 'a', 'space', 'left', 'enter', 'shift', 'ArrowLeft', 'KeyW', ...
    """

    def __init__(self):
        self._down = set()
        self._pressed = set()
        self._released = set()
        self._hooked = False
        self.prevent_scroll = True   # stop arrows/space from scrolling the page while playing

    def _hook(self):
        if self._hooked:
            return
        self._hooked = True
        _listen(js.window, "keydown", self._on_down)
        _listen(js.window, "keyup", self._on_up)
        _listen(js.window, "blur", self._on_blur)

    def _on_down(self, e):
        code = str(e.code)
        if not code:
            return
        if self.prevent_scroll and code in _SCROLL_KEYS and not _is_editable(e.target):
            e.preventDefault()
        if code not in self._down:
            self._down.add(code)
            self._pressed.add(code)

    def _on_up(self, e):
        code = str(e.code)
        if code in self._down:
            self._down.discard(code)
            self._released.add(code)

    def _on_blur(self, e=None):
        self._released.update(self._down)
        self._down.clear()

    def _any(self, source, names):
        self._hook()
        return any(code in source for n in names for code in _key_codes(n))

    def down(self, *names):
        """True while any of the keys is held."""
        return self._any(self._down, names)

    def pressed(self, *names):
        """True once, on the frame a key goes down."""
        return self._any(self._pressed, names)

    def released(self, *names):
        """True once, on the frame a key goes up."""
        return self._any(self._released, names)

    def axis(self, negative, positive):
        """-1, 0 or 1, for example keys.axis('left', 'right')."""
        return float(self.down(positive)) - float(self.down(negative))

    def end_frame(self):
        self._pressed.clear()
        self._released.clear()


keys = Keyboard()


# --------------------------------------------------------------------------
# Gamepad
# --------------------------------------------------------------------------

_PAD_BUTTONS = {
    "a": 0, "b": 1, "x": 2, "y": 3, "lb": 4, "rb": 5, "lt": 6, "rt": 7, "back": 8, "start": 9,
    "ls": 10, "rs": 11, "up": 12, "down": 13, "left": 14, "right": 15, "home": 16,
    "cross": 0, "circle": 1, "square": 2, "triangle": 3, "l1": 4, "r1": 5, "l2": 6, "r2": 7,
    "select": 8, "options": 9,
}
_PAD_AXES = {"lx": 0, "ly": 1, "rx": 2, "ry": 3}
_pads = {}


class Gamepad:
    """One controller using the standard layout: a b x y lb rb lt rt back start ls rs up down left right.

    Inside a loop the state is refreshed once per frame, so pressed() and released() work.
    """

    def __init__(self, index=0):
        self.index = int(index)
        self.deadzone = 0.15
        self._snap = None
        self._now = {}
        self._prev = {}
        self._pressed = set()
        self._released = set()
        self._poll()

    def _poll(self):
        snap = _inst().gamepad_snapshot(self.index)
        self._snap = None if _nil(snap) else snap.to_py()

    def _begin_frame(self):
        self._prev = self._now
        self._poll()
        self._now = {}
        if self._snap:
            self._now = {i: v >= 0.5 for i, v in enumerate(self._snap["buttons"])}
        for i, is_down in self._now.items():
            was = self._prev.get(i, False)
            if is_down and not was:
                self._pressed.add(i)
            elif was and not is_down:
                self._released.add(i)
        for i, was in self._prev.items():
            if was and not self._now.get(i, False):
                self._released.add(i)

    def _s(self):
        if not _state["driven"]:
            self._poll()
        return self._snap

    @property
    def connected(self):
        return self._s() is not None

    @property
    def id(self):
        s = self._s()
        return s["id"] if s else ""

    @staticmethod
    def _button_index(name):
        key = str(name).lower()
        if key not in _PAD_BUTTONS:
            raise ValueError(f"Unknown gamepad button '{name}'. Use one of: {', '.join(sorted(_PAD_BUTTONS))}")
        return _PAD_BUTTONS[key]

    def button(self, name):
        """Analog value 0..1 (triggers are analog)."""
        s = self._s()
        i = self._button_index(name)
        if not s or i >= len(s["buttons"]):
            return 0.0
        return float(s["buttons"][i])

    def down(self, name):
        return self.button(name) >= 0.5

    def pressed(self, name):
        return self._button_index(name) in self._pressed

    def released(self, name):
        return self._button_index(name) in self._released

    def raw_axis(self, name):
        s = self._s()
        i = _PAD_AXES[str(name).lower()]
        if not s or i >= len(s["axes"]):
            return 0.0
        return float(s["axes"][i])

    def axis(self, name):
        """Axis value with the dead zone removed: lx, ly, rx or ry (-1..1)."""
        v = self.raw_axis(name)
        dz = self.deadzone
        if abs(v) < dz:
            return 0.0
        return sign(v) * (abs(v) - dz) / (1 - dz)

    def _stick(self, ax, ay):
        x, y = self.raw_axis(ax), self.raw_axis(ay)
        mag = math.hypot(x, y)
        if mag < self.deadzone:
            return (0.0, 0.0)
        scale = min(1.0, (mag - self.deadzone) / (1 - self.deadzone)) / mag
        return (x * scale, y * scale)

    @property
    def left_stick(self):
        """(x, y) with a radial dead zone, each -1..1 and length at most 1."""
        return self._stick("lx", "ly")

    @property
    def right_stick(self):
        return self._stick("rx", "ry")

    def rumble(self, ms=200, strong=1.0, weak=1.0):
        """Vibrate the controller (Chrome and Edge). Returns False when unsupported."""
        return bool(_inst().gamepad_rumble(self.index, ms, strong, weak))


def gamepad(index=0):
    index = int(index)
    if index not in _pads:
        _pads[index] = Gamepad(index)
    return _pads[index]


def connected_gamepads():
    return [gamepad(i) for i in range(4) if gamepad(i).connected]


def on_gamepad_connected(callback):
    """callback(pad). Browsers only report a pad after its first button press."""
    return _listen(js.window, "gamepadconnected", lambda e: callback(gamepad(int(e.gamepad.index))))


def on_gamepad_disconnected(callback):
    return _listen(js.window, "gamepaddisconnected", lambda e: callback(gamepad(int(e.gamepad.index))))


# --------------------------------------------------------------------------
# Controls: one set of actions for keyboard, gamepad and touch
# --------------------------------------------------------------------------

class Controls:
    """Map actions to keyboard keys, gamepad buttons and on-screen touch controls.

        controls.bind("jump", "space", "up", "pad:a", "touch:jump_btn")
        controls.bind("left", "left", "a", "pad:left", "pad:lx-", "touch:dpad.left", "stick:move.left")

    Source formats:
        'space', 'a', 'ArrowLeft'   keyboard
        'pad:a', 'pad:left'         gamepad button on any connected pad
        'pad:lx-', 'pad:ry+'        gamepad stick direction (lx, ly, rx, ry)
        'touch:id'                  a touch_button() element
        'touch:id.left'             a dpad() direction (left, right, up, down)
        'stick:id.left'             a joystick() direction (left, right, up, down)
    """

    def __init__(self):
        self._bindings = {}
        self._pressed = set()
        self._released = set()
        self._was_down = {}
        self._elements = {}
        self.threshold = 0.5

    def bind(self, action, *sources):
        self._bindings.setdefault(action, [])
        for s in sources:
            if s not in self._bindings[action]:
                self._bindings[action].append(s)
        return self

    def unbind(self, action=None):
        if action is None:
            self._bindings.clear()
        else:
            self._bindings.pop(action, None)
        return self

    def use_defaults(self):
        """left/right/up/down (arrows, WASD, d-pad, left stick), action, cancel and pause."""
        self.bind("left", "left", "a", "pad:left", "pad:lx-")
        self.bind("right", "right", "d", "pad:right", "pad:lx+")
        self.bind("up", "up", "w", "pad:up", "pad:ly-")
        self.bind("down", "down", "s", "pad:down", "pad:ly+")
        self.bind("action", "space", "enter", "z", "pad:a")
        self.bind("cancel", "x", "pad:b")
        self.bind("pause", "escape", "p", "pad:start")
        return self

    @property
    def actions(self):
        return list(self._bindings)

    def _dom(self, element_id):
        el = self._elements.get(element_id)
        if el is None:
            el = js.document.getElementById(element_id)
            if _nil(el):
                return None
            self._elements[element_id] = el
        return el

    def _source(self, src):
        head, sep, rest = src.partition(":")
        if not sep:
            return 1.0 if keys.down(src) else 0.0
        if head == "pad":
            return self._pad_value(rest)
        if head == "touch":
            ident, _, part = rest.partition(".")
            el = self._dom(ident)
            return float(_inst().touch_value(el, part)) if el is not None else 0.0
        if head == "stick":
            ident, _, part = rest.partition(".")
            el = self._dom(ident)
            if el is None:
                return 0.0
            st = _inst().joystick_state(el)
            x, y = float(st.x), float(st.y)
            return {"left": max(0.0, -x), "right": max(0.0, x), "up": max(0.0, -y), "down": max(0.0, y)}.get(part, 0.0)
        raise ValueError(f"Unknown control source '{src}'")

    @staticmethod
    def _pad_value(name):
        best = 0.0
        for i in range(4):
            pad = gamepad(i)
            if not pad.connected:
                continue
            if name[-1:] in "+-" and name[:-1].lower() in _PAD_AXES:
                v = pad.axis(name[:-1])
                v = v if name[-1] == "+" else -v
                best = max(best, v)
            else:
                best = max(best, pad.button(name))
        return best

    def value(self, action):
        """0..1 strength of an action (analog for sticks and triggers)."""
        return max((self._source(s) for s in self._bindings.get(action, ())), default=0.0)

    def down(self, action):
        return self.value(action) >= self.threshold

    def pressed(self, action):
        return action in self._pressed

    def released(self, action):
        return action in self._released

    def axis(self, negative, positive):
        """-1..1 from two actions, for example controls.axis('left', 'right')."""
        return self.value(positive) - self.value(negative)

    def vector(self, left="left", right="right", up="up", down="down"):
        """Movement as a Vec2 with length at most 1 (diagonals are not faster)."""
        return Vec2(self.axis(left, right), self.axis(up, down)).clamp_length(1.0)

    def update(self):
        """Called automatically by loop(). Call it yourself only if you run your own frame loop."""
        for action, sources in self._bindings.items():
            is_down = self.value(action) >= self.threshold
            was = self._was_down.get(action, False)
            key_sources = [s for s in sources if ":" not in s]
            if (is_down and not was) or any(keys.pressed(s) for s in key_sources):
                self._pressed.add(action)
            if not is_down and (was or any(keys.released(s) for s in key_sources)):
                self._released.add(action)
            self._was_down[action] = is_down

    def end_frame(self):
        self._pressed.clear()
        self._released.clear()


controls = Controls()


# --------------------------------------------------------------------------
# Game loop
# --------------------------------------------------------------------------

def _accepts_args(fn):
    import inspect
    try:
        params = inspect.signature(fn).parameters.values()
    except (TypeError, ValueError):
        return True
    return any(p.kind in (p.VAR_POSITIONAL, p.POSITIONAL_ONLY, p.POSITIONAL_OR_KEYWORD) for p in params)


def _begin_frame():
    for pad in list(_pads.values()):
        pad._begin_frame()
    if controls._bindings:
        if any(":" in s and s.startswith("pad:") for srcs in controls._bindings.values() for s in srcs):
            for i in range(4):
                gamepad(i)
        controls.update()


def _consume_edges():
    keys.end_frame()
    controls.end_frame()
    for pad in _pads.values():
        pad._pressed.clear()
        pad._released.clear()


class Loop:
    """A requestAnimationFrame game loop.

        @loop
        def update(dt):          # dt = seconds since the previous frame
            ...

        loop(update, render=draw, fixed=1/60)   # fixed timestep physics + render()

    Options: fps (cap), fixed (seconds per physics step), max_dt (clamp after tab switches).
    Methods: stop(), pause(), resume(), start().  Info: time, frame, fps, running, paused, alpha.
    """

    def __init__(self, update, render=None, fixed=None, fps=None, max_dt=0.1, autostart=True):
        self._update = update
        self._render = render
        self._update_args = _accepts_args(update)
        self.fixed = float(fixed) if fixed else None
        self.max_dt = float(max_dt)
        self._min_interval = (1.0 / float(fps)) if fps else 0.0
        self.running = False
        self.paused = False
        self.time = 0.0
        self.frame = 0
        self.fps = 0.0
        self.alpha = 0.0
        self._acc = 0.0
        self._last = None
        self._raf = None
        self._fps_t = 0.0
        self._fps_n = 0
        self._proxy = create_proxy(self._tick)
        if autostart:
            self.start()

    def __call__(self, *args, **kwargs):
        return self._update(*args, **kwargs)

    def start(self):
        if self.running:
            return self
        self.running = True
        self._last = None
        _state["driven"] = True
        self._raf = js.requestAnimationFrame(self._proxy)
        return self

    def stop(self):
        self.running = False
        if self._raf is not None:
            try:
                js.cancelAnimationFrame(self._raf)
            except Exception:
                pass
            self._raf = None
        return self

    def pause(self):
        self.paused = True
        return self

    def resume(self):
        self.paused = False
        self._last = None
        return self

    def toggle_pause(self):
        return self.resume() if self.paused else self.pause()

    def _call(self, fn, takes_args, *args):
        result = fn(*args) if takes_args else fn()
        if asyncio.iscoroutine(result):
            asyncio.ensure_future(result)

    def _tick(self, ts):
        if not self.running:
            return
        self._raf = js.requestAnimationFrame(self._proxy)
        now = float(ts) / 1000.0
        if self._last is None:
            self._last = now - 1.0 / 60
        elapsed = now - self._last
        if elapsed < self._min_interval - 0.002:
            return
        self._last = now
        dt = min(elapsed, self.max_dt)
        if self.paused:
            return
        try:
            self._frame(dt)
        except Exception:
            import traceback
            self.stop()
            _report("Game loop stopped: " + traceback.format_exc())

    def _frame(self, dt):
        _begin_frame()
        if self.fixed:
            self._acc += dt
            steps = 0
            while self._acc >= self.fixed and steps < 8:
                self._call(self._update, self._update_args, self.fixed)
                _consume_edges()
                self._acc -= self.fixed
                steps += 1
            if steps == 8:
                self._acc = 0.0
            self.alpha = self._acc / self.fixed
        else:
            self._call(self._update, self._update_args, dt)
            _consume_edges()
        if self._render is not None:
            self._call(self._render, _accepts_args(self._render))
        self.time += dt
        self.frame += 1
        self._fps_t += dt
        self._fps_n += 1
        if self._fps_t >= 0.5:
            self.fps = self._fps_n / self._fps_t
            self._fps_t = 0.0
            self._fps_n = 0


def loop(update=None, render=None, **options):
    """Start a game loop. Works as a function call or as a decorator, with or without options."""
    if update is None:
        return lambda fn: Loop(fn, render, **options)
    return Loop(update, render, **options)


# --------------------------------------------------------------------------
# Canvas, images, sprites
# --------------------------------------------------------------------------

def _css(color):
    if isinstance(color, (tuple, list)):
        if len(color) >= 4:
            return f"rgba({int(color[0])},{int(color[1])},{int(color[2])},{float(color[3])})"
        return f"rgb({int(color[0])},{int(color[1])},{int(color[2])})"
    return str(color)


class Image:
    """A loaded picture. Get one with: img = await load_image('player.png')"""

    def __init__(self, js_image):
        self.js = js_image

    @property
    def width(self):
        return int(self.js.width)

    @property
    def height(self):
        return int(self.js.height)


async def load_image(url, cors=False):
    """Load a picture. Pass cors=True only if you need to read its pixels back (needs CORS headers)."""
    return Image(await _inst().load_image(str(url), bool(cors)))


async def load_images(mapping, cors=False):
    """images = await load_images({'hero': 'hero.png', 'tiles': 'tiles.png'})"""
    names = list(mapping)
    loaded = await asyncio.gather(*[load_image(mapping[n], cors) for n in names])
    return dict(zip(names, loaded))


def _drawable(img):
    if isinstance(img, Image):
        return img.js
    if isinstance(img, _pytml.Element):
        return img._obj
    return img


class Canvas(_pytml.Element):
    """A 2D game screen with crisp HiDPI rendering and simple drawing calls.

        screen = Canvas("game", 480, 320)             # <canvas id="game">
        screen.clear("#111")
        screen.rect(10, 10, 32, 32, "#4af")
        screen.text("Score 10", 8, 8, size=14)

    Options: pixelated=True (crisp pixel art), fit=True (scale down to fit its container).
    Logical size is width x height no matter the screen density. screen.ctx is the raw 2D context.
    """

    def __init__(self, target, width=None, height=None, pixelated=False, fit=False, hidpi=True):
        obj = _element_of(target)
        super().__init__(obj)
        w = int(width if width is not None else obj.width)
        h = int(height if height is not None else obj.height)
        self._w, self._h = w, h
        ratio = 1.0
        if hidpi:
            ratio = max(1.0, min(3.0, float(js.window.devicePixelRatio or 1)))
        self._ratio = ratio
        obj.width = int(w * ratio)
        obj.height = int(h * ratio)
        if fit:
            obj.style.width = "100%"
            obj.style.maxWidth = f"{w}px"
            obj.style.height = "auto"
            obj.style.aspectRatio = f"{w} / {h}"
        else:
            obj.style.width = f"{w}px"
            obj.style.height = f"{h}px"
        obj.style.touchAction = "none"
        self.ctx = obj.getContext("2d")
        self.ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
        if pixelated:
            obj.style.imageRendering = "pixelated"
            self.ctx.imageSmoothingEnabled = False
        self.mouse_x = 0.0
        self.mouse_y = 0.0
        self.mouse_down = False
        _listen(obj, "pointermove", self._on_pointer)
        _listen(obj, "pointerdown", self._on_pointer_down)
        _listen(js.window, "pointerup", self._on_pointer_up)

    @classmethod
    def create(cls, width, height, **options):
        """An off-screen canvas, handy for building sprites in code."""
        return cls(js.document.createElement("canvas"), width, height, **options)

    @property
    def width(self):
        return self._w

    @property
    def height(self):
        return self._h

    # pointer in logical canvas coordinates
    def to_canvas(self, client_x, client_y):
        r = self._obj.getBoundingClientRect()
        sx = self._w / r.width if r.width else 1.0
        sy = self._h / r.height if r.height else 1.0
        return ((float(client_x) - r.left) * sx, (float(client_y) - r.top) * sy)

    def _on_pointer(self, e):
        self.mouse_x, self.mouse_y = self.to_canvas(e.clientX, e.clientY)

    def _on_pointer_down(self, e):
        self._on_pointer(e)
        self.mouse_down = True

    def _on_pointer_up(self, e):
        self.mouse_down = False

    # drawing
    def clear(self, color=None):
        c = self.ctx
        if color is None:
            c.clearRect(0, 0, self._w, self._h)
        else:
            c.fillStyle = _css(color)
            c.fillRect(0, 0, self._w, self._h)

    def rect(self, x, y, w, h, color="#fff", fill=True, line_width=1):
        c = self.ctx
        if fill:
            c.fillStyle = _css(color)
            c.fillRect(x, y, w, h)
        else:
            c.strokeStyle = _css(color)
            c.lineWidth = line_width
            c.strokeRect(x, y, w, h)

    def circle(self, x, y, r, color="#fff", fill=True, line_width=1):
        c = self.ctx
        c.beginPath()
        c.arc(x, y, max(0, r), 0, math.tau)
        if fill:
            c.fillStyle = _css(color)
            c.fill()
        else:
            c.strokeStyle = _css(color)
            c.lineWidth = line_width
            c.stroke()

    def line(self, x1, y1, x2, y2, color="#fff", width=1):
        c = self.ctx
        c.strokeStyle = _css(color)
        c.lineWidth = width
        c.beginPath()
        c.moveTo(x1, y1)
        c.lineTo(x2, y2)
        c.stroke()

    def polygon(self, points, color="#fff", fill=True, line_width=1):
        pts = list(points)
        if len(pts) < 2:
            return
        c = self.ctx
        c.beginPath()
        c.moveTo(pts[0][0], pts[0][1])
        for px, py in pts[1:]:
            c.lineTo(px, py)
        c.closePath()
        if fill:
            c.fillStyle = _css(color)
            c.fill()
        else:
            c.strokeStyle = _css(color)
            c.lineWidth = line_width
            c.stroke()

    def text(self, s, x, y, color="#fff", size=16, font="system-ui, sans-serif", align="left", baseline="top", bold=False):
        c = self.ctx
        c.font = f"{'bold ' if bold else ''}{int(size)}px {font}"
        c.textAlign = align
        c.textBaseline = baseline
        c.fillStyle = _css(color)
        c.fillText(str(s), x, y)

    def measure_text(self, s, size=16, font="system-ui, sans-serif", bold=False):
        c = self.ctx
        c.font = f"{'bold ' if bold else ''}{int(size)}px {font}"
        return float(c.measureText(str(s)).width)

    def draw_image(self, img, x, y, w=None, h=None, src=None, flip_x=False, flip_y=False, rotation=0.0, alpha=1.0):
        """Draw an Image or another Canvas. src=(sx, sy, sw, sh) picks part of it; rotation is in radians."""
        el = _drawable(img)
        sx, sy, sw, sh = src if src else (0, 0, el.width, el.height)
        dw = sw if w is None else w
        dh = sh if h is None else h
        c = self.ctx
        if flip_x or flip_y or rotation or alpha != 1.0:
            c.save()
            c.translate(x + dw / 2, y + dh / 2)
            if rotation:
                c.rotate(rotation)
            c.scale(-1 if flip_x else 1, -1 if flip_y else 1)
            c.globalAlpha = alpha
            c.drawImage(el, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh)
            c.restore()
        else:
            c.drawImage(el, sx, sy, sw, sh, x, y, dw, dh)

    def save(self):
        self.ctx.save()

    def restore(self):
        self.ctx.restore()

    def translate(self, x, y):
        self.ctx.translate(x, y)

    def rotate(self, radians):
        self.ctx.rotate(radians)

    def scale(self, sx, sy=None):
        self.ctx.scale(sx, sx if sy is None else sy)


class SpriteSheet:
    """Cut a grid image into numbered frames (left to right, top to bottom)."""

    def __init__(self, image, frame_width, frame_height, margin=0, spacing=0):
        self.image = image
        self.fw, self.fh = int(frame_width), int(frame_height)
        self.margin, self.spacing = int(margin), int(spacing)
        el = _drawable(image)
        usable = int(el.width) - 2 * self.margin + self.spacing
        self.columns = max(1, usable // (self.fw + self.spacing))
        rows = max(1, (int(el.height) - 2 * self.margin + self.spacing) // (self.fh + self.spacing))
        self.count = self.columns * rows

    def frame(self, index):
        i = int(index) % self.count
        col, row = i % self.columns, i // self.columns
        return (self.margin + col * (self.fw + self.spacing), self.margin + row * (self.fh + self.spacing), self.fw, self.fh)

    def draw(self, canvas, index, x, y, w=None, h=None, **options):
        canvas.draw_image(self.image, x, y, w, h, src=self.frame(index), **options)


class Animation:
    """Play frames of a SpriteSheet:  walk = Animation(sheet, [0, 1, 2, 3], fps=8)"""

    def __init__(self, sheet, frames, fps=10, loop=True):
        self.sheet = sheet
        self.frames = list(frames)
        self.fps = float(fps)
        self.loop = loop
        self.time = 0.0
        self.playing = True

    def reset(self):
        self.time = 0.0
        self.playing = True

    @property
    def index(self):
        n = int(self.time * self.fps)
        if self.loop:
            return n % len(self.frames)
        return min(n, len(self.frames) - 1)

    @property
    def finished(self):
        return not self.loop and int(self.time * self.fps) >= len(self.frames) - 1

    @property
    def frame(self):
        return self.frames[self.index]

    def update(self, dt):
        if self.playing:
            self.time += dt

    def draw(self, canvas, x, y, w=None, h=None, **options):
        self.sheet.draw(canvas, self.frame, x, y, w, h, **options)


# --------------------------------------------------------------------------
# Sound
# --------------------------------------------------------------------------

_noop = create_proxy(lambda *a: None)
_musics = []


class SoundHandle:
    def __init__(self, handle):
        self._h = handle

    def stop(self):
        if self._h:
            _inst().audio.stop(self._h)


class Sound:
    """A loaded sound effect. Overlapping plays are fine, so rapid-fire shots just work."""

    def __init__(self, url, volume=1.0):
        self.url = str(url)
        self.volume = float(volume)

    def play(self, volume=1.0, loop=False, rate=1.0, pan=0.0):
        h = _inst().audio.play(self.url, self.volume * float(volume), bool(loop), float(rate), float(pan))
        return SoundHandle(int(h))


async def load_sound(url, volume=1.0):
    """jump = await load_sound('jump.wav');  jump.play()"""
    await _inst().audio.load(str(url))
    return Sound(url, volume)


class _Sfx:
    """Built-in retro sound effects. No files needed:  sfx.play('coin')"""

    def play(self, name, volume=0.25):
        _inst().audio.preset(str(name), float(volume))

    @property
    def names(self):
        return list(_inst().audio.presetNames().to_py())

    def __getattr__(self, name):
        if name.startswith("_"):
            raise AttributeError(name)
        return lambda volume=0.25: self.play(name, volume)


sfx = _Sfx()


def beep(freq=440, ms=120, wave="square", volume=0.25, slide=0):
    """Play a synthesized tone. wave: square, sine, triangle or sawtooth. slide changes pitch by Hz."""
    _inst().audio.tone(float(freq), float(ms), str(wave), float(volume), float(slide))


class _AudioControl:
    @property
    def volume(self):
        return float(_inst().audio.volume)

    @volume.setter
    def volume(self, v):
        _inst().audio.volume = float(v)

    @property
    def muted(self):
        return bool(_inst().audio.muted)

    @muted.setter
    def muted(self, v):
        _inst().audio.muted = bool(v)
        for m in _musics:
            m._el.muted = bool(v)

    def stop_all(self):
        _inst().audio.stopAll()


audio = _AudioControl()
_inst().audio.hookUnlock()


class Music:
    """Streaming background music:  song = music('theme.mp3');  song.play()"""

    def __init__(self, url, loop=True, volume=0.6):
        self._el = js.Audio.new(str(url))
        self._el.loop = bool(loop)
        self._el.volume = clamp(float(volume), 0.0, 1.0)
        self._el.muted = audio.muted
        _musics.append(self)

    def play(self):
        p = self._el.play()
        if p is not None:
            p.catch(_noop)
        return self

    def pause(self):
        self._el.pause()
        return self

    def stop(self):
        self._el.pause()
        self._el.currentTime = 0
        return self

    @property
    def volume(self):
        return float(self._el.volume)

    @volume.setter
    def volume(self, v):
        self._el.volume = clamp(float(v), 0.0, 1.0)

    @property
    def playing(self):
        return not bool(self._el.paused)


def music(url, loop=True, volume=0.6):
    return Music(url, loop, volume)


# --------------------------------------------------------------------------
# Saving
# --------------------------------------------------------------------------

_SAVE_PREFIX = "pytml:save:"


def save_game(key, data):
    """Store any JSON-friendly value in the browser. Returns False if storage is unavailable."""
    try:
        _inst().storage_set(_SAVE_PREFIX + str(key), json.dumps(data))
        return True
    except Exception:
        return False


def load_game(key, default=None):
    try:
        raw = _inst().storage_get(_SAVE_PREFIX + str(key), None)
        return default if raw is None else json.loads(str(raw))
    except Exception:
        return default


def delete_game(key):
    try:
        _inst().storage_remove(_SAVE_PREFIX + str(key))
        return True
    except Exception:
        return False


class HighScores:
    """A persistent top-N table.

        scores = HighScores("space-shooter")
        rank = scores.submit(1200, "AR")     # 1 = new best, None = did not make the table
        scores.best, scores.top(5)

    Use lower_is_better=True for race times.
    """

    def __init__(self, key, limit=10, lower_is_better=False):
        self._key = "highscores:" + str(key)
        self.limit = int(limit)
        self.lower_is_better = lower_is_better
        data = load_game(self._key, [])
        self._entries = data if isinstance(data, list) else []

    def _sorted(self):
        return sorted(self._entries, key=lambda e: e["score"], reverse=not self.lower_is_better)[:self.limit]

    def submit(self, score, name=""):
        entry = {"score": score, "name": str(name), "date": _time.strftime("%Y-%m-%d")}
        self._entries.append(entry)
        self._entries = self._sorted()
        save_game(self._key, self._entries)
        for i, e in enumerate(self._entries):
            if e is entry:
                return i + 1
        return None

    @property
    def best(self):
        return self._entries[0]["score"] if self._entries else None

    def top(self, n=None):
        return list(self._entries if n is None else self._entries[:int(n)])

    def clear(self):
        self._entries = []
        delete_game(self._key)


# --------------------------------------------------------------------------
# Touch controls, fullscreen, vibration
# --------------------------------------------------------------------------

class TouchButton(_pytml.Element):
    @property
    def down(self):
        return bool(_inst().touch_value(self._obj, ""))


def touch_button(target, label=None):
    """Turn an element into an on-screen button with a .down state (also bindable as 'touch:id')."""
    el = _element_of(target)
    _inst().makeTouchButton(el)
    if label is not None:
        el.textContent = str(label)
    return TouchButton(el)


class DPad(_pytml.Element):
    def _part(self, name):
        return bool(_inst().touch_value(self._obj, name))

    @property
    def left(self):
        return self._part("left")

    @property
    def right(self):
        return self._part("right")

    @property
    def up(self):
        return self._part("up")

    @property
    def down(self):
        return self._part("down")

    @property
    def x(self):
        return float(self.right) - float(self.left)

    @property
    def y(self):
        return float(self.down) - float(self.up)


def dpad(target):
    """Turn an element into an on-screen D-pad. Bind directions as 'touch:id.left' and so on."""
    el = _element_of(target)
    _inst().makeDPad(el)
    return DPad(el)


async def fullscreen(target=None):
    """Go fullscreen (must be called from a click or key handler). Pass an element to fullscreen just that."""
    el = js.document.documentElement if target is None else _element_of(target)
    await el.requestFullscreen()


async def exit_fullscreen():
    await _inst().exit_fullscreen()


def vibrate(pattern=50):
    """Vibrate a phone for ms, or follow a pattern like [100, 50, 100]. Returns False if unsupported."""
    if isinstance(pattern, (list, tuple)):
        pattern = to_js(list(pattern))
    return bool(_inst().vibrate(pattern))
`;

  const PYTHON_MODULE = String.raw`
import js
import asyncio
try:
    import inspect as _inspect
except ImportError:
    _inspect = None
import json as _json
try:
    from urllib.parse import urlencode as _urlencode, parse_qsl as _parse_qsl
except ImportError:
    _urlencode = None
    _parse_qsl = None
try:
    from pyodide.ffi import create_proxy
except ImportError:
    def create_proxy(fn):
        return fn
try:
    from pyodide.ffi import jsnull as _JSNULL
except ImportError:
    _JSNULL = None
try:
    import html as _html_escape
except ImportError:
    _html_escape = None


_callbacks = []
_secure_bridges = {}


def _nil(value):
    return value is None or (_JSNULL is not None and value is _JSNULL)


def _is_awaitable(res):
    if res is None:
        return False
    if _inspect is not None and hasattr(_inspect, 'isawaitable'):
        return _inspect.isawaitable(res)
    return hasattr(res, '__await__') or (hasattr(asyncio, 'iscoroutine') and asyncio.iscoroutine(res)) or type(res).__name__ in ('generator', 'coroutine')


def _spawn(coro):
    async def _guarded():
        try:
            return await coro
        except Exception as exc:
            try:
                import traceback
                msg = ''.join(traceback.format_exception(type(exc), exc, exc.__traceback__))
            except Exception:
                msg = str(exc)
            try:
                js.pytmlInstance.addError(msg)
            except Exception:
                pass
            return None
    wrapped = _guarded()
    if hasattr(asyncio, 'create_task'):
        return asyncio.create_task(wrapped)
    return asyncio.ensure_future(wrapped)


def _accepts_args(fn):
    if _inspect is None:
        return True
    try:
        params = _inspect.signature(fn).parameters.values()
    except (TypeError, ValueError):
        return True
    return any(p.kind in (p.VAR_POSITIONAL, p.POSITIONAL_ONLY, p.POSITIONAL_OR_KEYWORD) for p in params)


def _invoke_cb(fn, *args):
    if _inspect is None:
        try:
            res = fn(*args)
        except TypeError:
            res = fn()
    else:
        res = fn(*args) if _accepts_args(fn) else fn()
    if _is_awaitable(res):
        _spawn(res)
    return res

class Event(dict):
    """Dictionary-like browser event with default-control helpers."""
    def __init__(self, data, raw):
        super().__init__(data)
        self._raw = raw
    def __getattr__(self, name):
        try:
            return self[name]
        except KeyError as exc:
            raise AttributeError(name) from exc
    def prevent_default(self):
        self._raw.preventDefault()
    def stop_propagation(self):
        self._raw.stopPropagation()
    def stop_immediate_propagation(self):
        self._raw.stopImmediatePropagation()

class Element:
    def __init__(self, obj):
        self._obj = obj

    @property
    def element(self): return self._obj
    @property
    def value(self): return self._obj.value if hasattr(self._obj, 'value') else ''
    @value.setter
    def value(self, value): self._obj.value = '' if value is None else str(value)
    @property
    def num(self):
        """Parse value (or text) as int/float, returning 0 if empty or invalid."""
        raw = self.value if hasattr(self._obj, 'value') else self.text
        s = str(raw).strip()
        if not s:
            return 0
        try:
            return float(s) if ('.' in s or 'e' in s.lower()) else int(s)
        except ValueError:
            try:
                return float(s)
            except ValueError:
                return 0
    @property
    def text(self): return self._obj.textContent or ''
    @text.setter
    def text(self, value): self._obj.textContent = '' if value is None else str(value)
    @property
    def html(self): return self._obj.innerHTML or ''
    @html.setter
    def html(self, value): self._obj.innerHTML = '' if value is None else str(value)
    @property
    def checked(self): return bool(getattr(self._obj, 'checked', False))
    @checked.setter
    def checked(self, value): self._obj.checked = bool(value)
    @property
    def selected(self): return bool(getattr(self._obj, 'selected', False))
    @selected.setter
    def selected(self, value): self._obj.selected = bool(value)
    @property
    def disabled(self): return bool(getattr(self._obj, 'disabled', False))
    @disabled.setter
    def disabled(self, value): self._obj.disabled = bool(value)
    @property
    def visible(self): return bool(js.pytmlInstance.element(self._obj).visible)
    @visible.setter
    def visible(self, value): js.pytmlInstance.element(self._obj).visible = bool(value)
    @property
    def id(self): return str(self._obj.id)
    @property
    def tag(self): return str(self._obj.tagName).lower()
    @property
    def placeholder(self): return getattr(self._obj, 'placeholder', '')
    @placeholder.setter
    def placeholder(self, value): self._obj.placeholder = str(value)
    @property
    def class_name(self): return str(self._obj.className)
    @class_name.setter
    def class_name(self, value): self._obj.className = str(value)
    @property
    def x(self): return float(self._obj.getBoundingClientRect().x)
    @property
    def y(self): return float(self._obj.getBoundingClientRect().y)
    @property
    def width(self): return float(self._obj.getBoundingClientRect().width)
    @property
    def height(self): return float(self._obj.getBoundingClientRect().height)
    @property
    def scroll_top(self): return float(getattr(self._obj, 'scrollTop', 0))
    @scroll_top.setter
    def scroll_top(self, value): self._obj.scrollTop = float(value)
    @property
    def scroll_left(self): return float(getattr(self._obj, 'scrollLeft', 0))
    @scroll_left.setter
    def scroll_left(self, value): self._obj.scrollLeft = float(value)
    @property
    def files(self):
        files = getattr(self._obj, 'files', None)
        if not files:
            return []
        return [{'name': f.name, 'size': int(f.size), 'type': f.type, 'last_modified': int(f.lastModified)} for f in files]

    def attr(self, name): return self._obj.getAttribute(str(name))
    def set_attr(self, name, value): self._obj.setAttribute(str(name), str(value))
    def remove_attr(self, name): self._obj.removeAttribute(str(name))
    def add_class(self, name): self._obj.classList.add(str(name))
    def remove_class(self, name): self._obj.classList.remove(str(name))
    def toggle_class(self, name, force=None):
        if force is None:
            return bool(self._obj.classList.toggle(str(name)))
        return bool(self._obj.classList.toggle(str(name), bool(force)))
    def has_class(self, name): return bool(self._obj.classList.contains(str(name)))
    def show(self):
        self.visible = True
        return self
    def hide(self):
        self.visible = False
        return self
    def toggle(self):
        self.visible = not self.visible
        return self
    def _set_css_prop(self, k, v):
        prop = str(k)
        if '-' in prop:
            self._obj.style.setProperty(prop, str(v))
        else:
            setattr(self._obj.style, prop, str(v))

    def css(self, name, value=None):
        """Get or set inline CSS: el.css('color', 'red') or el.css({'color': 'red'})."""
        if isinstance(name, dict):
            for k, v in name.items():
                self._set_css_prop(k, v)
            return self
        if value is None:
            return self.get_style(name)
        self._set_css_prop(name, value)
        return self
    def focus(self): self._obj.focus()
    def blur(self): self._obj.blur()
    def click(self, callback=None, options=None):
        """Trigger a click when called with no args, or bind a click handler / @el.click decorator."""
        if callback is None:
            return self._obj.click()
        self.on('click', callback, options)
        return callback
    def input(self, callback=None, options=None):
        if callback is None:
            return lambda fn: (self.on('input', fn, options), fn)[1]
        self.on('input', callback, options)
        return callback
    def change(self, callback=None, options=None):
        if callback is None:
            return lambda fn: (self.on('change', fn, options), fn)[1]
        self.on('change', callback, options)
        return callback
    def keydown(self, callback=None, options=None):
        if callback is None:
            return lambda fn: (self.on('keydown', fn, options), fn)[1]
        self.on('keydown', callback, options)
        return callback
    def keyup(self, callback=None, options=None):
        if callback is None:
            return lambda fn: (self.on('keyup', fn, options), fn)[1]
        self.on('keyup', callback, options)
        return callback
    def submit(self, callback=None, prevent=True, options=None):
        def bind(fn):
            def wrapped(ev):
                if prevent:
                    ev.prevent_default()
                return _invoke_cb(fn, ev)
            self.on('submit', wrapped, options)
            return fn
        if callback is None:
            return bind
        return bind(callback)
    def remove(self): self._obj.remove()
    def clear(self): js.pytmlInstance.clear_element(self._obj)
    def scroll_to(self, x=0, y=0, behavior='auto'): js.pytmlInstance.scroll_element(self._obj, x, y, behavior)
    def into_view(self, **kwargs): self._obj.scrollIntoView(kwargs)
    def set_style(self, name, value): self._obj.style[str(name)] = str(value)
    def get_style(self, name): return str(js.pytmlInstance.get_style(self._obj, str(name)))
    def emit(self, name, detail=None): js.pytmlInstance.emit(self._obj, str(name), detail or {})

    def on(self, event, callback=None, options=None):
        if callback is None:
            def decorator(fn):
                self.on(event, fn, options)
                return fn
            return decorator

        def handler(raw):
            try:
                normalized = _json.loads(str(js.pytmlInstance.api_event_json(raw)))
                _invoke_cb(callback, Event(normalized, raw))
                return None
            except Exception:
                try:
                    import traceback
                    js.pytmlInstance.addError(traceback.format_exc())
                except Exception as exc:
                    js.pytmlInstance.addError(str(exc))
                return None
        proxy = create_proxy(handler)
        self._obj.addEventListener(str(event), proxy, options)
        _callbacks.append((self._obj, str(event), callback, proxy))

        def off():
            try:
                self._obj.removeEventListener(str(event), proxy, options)
            finally:
                try: proxy.destroy()
                except Exception: pass
                try: _callbacks.remove((self._obj, str(event), callback, proxy))
                except ValueError: pass
        return off

    def off(self, event, callback):
        keep = []
        for obj, ev, cb, proxy in _callbacks:
            if obj is self._obj and ev == str(event) and cb is callback:
                try: obj.removeEventListener(ev, proxy)
                except Exception: pass
                try: proxy.destroy()
                except Exception: pass
            else:
                keep.append((obj, ev, cb, proxy))
        _callbacks[:] = keep

    def on_click(self, callback=None, options=None): return self.on('click', callback, options)
    def on_input(self, callback=None, options=None): return self.on('input', callback, options)
    def on_change(self, callback=None, options=None): return self.on('change', callback, options)
    def on_keydown(self, callback=None, options=None): return self.on('keydown', callback, options)
    def on_keyup(self, callback=None, options=None): return self.on('keyup', callback, options)
    def on_scroll(self, callback=None, options=None): return self.on('scroll', callback, options)
    def play(self): return self._obj.play()
    def pause(self): return self._obj.pause()
    def request_fullscreen(self): return self._obj.requestFullscreen()
    def canvas_context(self, kind='2d'): return self._obj.getContext(str(kind))

class Joystick(Element):
    @property
    def joystick_x(self): return float(js.pytmlInstance.joystick_state(self._obj)['x'])
    @property
    def joystick_y(self): return float(js.pytmlInstance.joystick_state(self._obj)['y'])
    @property
    def magnitude(self): return float(js.pytmlInstance.joystick_state(self._obj)['magnitude'])
    @property
    def angle(self): return float(js.pytmlInstance.joystick_state(self._obj)['angle'])
    @property
    def active(self): return bool(js.pytmlInstance.joystick_state(self._obj)['active'])


def element(target): return Element(js.pytmlInstance.element(target).element)
def get(target): return element(target)
def query(selector): return element(selector)
def query_all(selector): return [Element(x) for x in js.document.querySelectorAll(str(selector))]
def joystick(target): return Joystick(js.pytmlInstance.makeJoystick(target).element)
async def sleep(ms): await js.pytmlInstance.sleep(int(ms))
def timeout(callback, ms):
    from pyodide.ffi import create_proxy
    return js.pytmlInstance.setTimeout(create_proxy(callback), int(ms))
def interval(callback, ms):
    from pyodide.ffi import create_proxy
    return js.pytmlInstance.setInterval(create_proxy(callback), int(ms))
def clear_timeout(timer_id): return js.pytmlInstance.clearTimeout(int(timer_id))
def clear_interval(timer_id): return js.pytmlInstance.clearInterval(int(timer_id))
async def clipboard_copy(text): await js.pytmlInstance.clipboard_write(str(text))
async def clipboard_read(): return await js.pytmlInstance.clipboard_read()
def alert(message): return js.pytmlInstance.alert(str(message))
def confirm(message): return bool(js.pytmlInstance.confirm(str(message)))
def gamepads(): return js.pytmlInstance.gamepads()
def storage_get(key, fallback=None): return js.pytmlInstance.storage_get(key, fallback)
def storage_set(key, value): return js.pytmlInstance.storage_set(key, value)
def storage_remove(key): return js.pytmlInstance.storage_remove(key)
def escape(text):
    """Safely escape HTML characters (<, >, &) from user input."""
    if _html_escape is not None:
        return _html_escape.escape(str(text))
    s = str(text)
    return s.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;').replace('"', '&quot;')


# ---- Pytml 2.7.0 Beginner Helpers -------------------------------------------

def _resolve_el(target):
    if isinstance(target, Element):
        return target
    if isinstance(target, str):
        return element(target)
    return Element(target)


def _default_event(el):
    tag = el.tag
    if tag in ('input', 'textarea', 'select'):
        return 'input'
    if tag == 'form':
        return 'submit'
    return 'click'


def on(target, event=None, callback=None, prevent=None):
    """Beginner-friendly event binding & decorator.

        @on(btn1)
        def greet():
            out1.text = "Hello!"

        @on(name, "input")
        def typed():
            ...
    """
    el = _resolve_el(target)
    if callable(event) and callback is None:
        callback = event
        event = None
    inferred = event is None
    ev_name = _default_event(el) if inferred else str(event)
    should_prevent = (ev_name == 'submit') if prevent is None else bool(prevent)

    def bind(fn):
        if should_prevent and ev_name == 'submit':
            def wrapped(ev):
                ev.prevent_default()
                return _invoke_cb(fn, ev)
            el.on(ev_name, wrapped)
        else:
            el.on(ev_name, fn)
        return fn

    if callback is None:
        return bind
    return bind(callback)


class Timer:
    """Handle returned by every() and after(), also callable like the wrapped function."""
    def __init__(self, fn, seconds, repeat=True):
        self._fn = fn
        self.seconds = float(seconds)
        self.repeat = bool(repeat)
        self.active = True
        ms = max(0, int(round(self.seconds * 1000)))

        def tick():
            if not self.active:
                return
            try:
                res = self._fn()
                if _is_awaitable(res):
                    _spawn(res)
            except Exception:
                import traceback
                js.pytmlInstance.addError(traceback.format_exc())
            finally:
                if not self.repeat:
                    self.active = False

        self._proxy = create_proxy(tick)
        if self.repeat:
            self._id = js.pytmlInstance.setInterval(self._proxy, ms)
        else:
            self._id = js.pytmlInstance.setTimeout(self._proxy, ms)

    def __call__(self, *args, **kwargs):
        return self._fn(*args, **kwargs)

    def stop(self):
        if not self.active:
            return
        self.active = False
        if self.repeat:
            js.pytmlInstance.clearInterval(int(self._id))
        else:
            js.pytmlInstance.clearTimeout(int(self._id))


def every(seconds, callback=None):
    """Run a function repeatedly every N seconds (decorator or direct call)."""
    if callback is None:
        return lambda fn: Timer(fn, seconds, repeat=True)
    return Timer(callback, seconds, repeat=True)


def after(seconds, callback=None):
    """Run a function once after N seconds (decorator or direct call)."""
    if callback is None:
        return lambda fn: Timer(fn, seconds, repeat=False)
    return Timer(callback, seconds, repeat=False)


async def ask(prompt=""):
    """Ask the user for input in the browser prompt box."""
    return await js.pytmlInstance.getUserInput(str(prompt))


def say(*args, to=None, sep=" "):
    """Print text or write it directly to an element: say('Hi!', to=result)."""
    text = sep.join(str(a) for a in args)
    if to is not None:
        _resolve_el(to).text = text
    else:
        print(text)


_DATA_PREFIX = "pytml:data:"


def save(key, value):
    """Save any JSON-friendly Python value (dict, list, int, bool, str) to localStorage."""
    storage_set(_DATA_PREFIX + str(key), _json.dumps(value))
    return True


def load(key, default=None):
    """Load a value previously saved with save()."""
    raw = storage_get(_DATA_PREFIX + str(key), None)
    if _nil(raw):
        return default
    try:
        return _json.loads(str(raw))
    except Exception:
        return str(raw)


def forget(key):
    """Remove a key saved with save()."""
    storage_remove(_DATA_PREFIX + str(key))
    return True


async def _http(url, method="GET", body=None, headers=None, credentials="same-origin"):
    hdrs = dict(headers or {})
    body_str = None
    if body is not None:
        if isinstance(body, (dict, list)):
            body_str = _json.dumps(body)
            if not any(k.lower() == "content-type" for k in hdrs):
                hdrs["Content-Type"] = "application/json"
        else:
            body_str = str(body)
    res = await js.pytmlInstance.http_request(str(url), str(method), body_str, _json.dumps(hdrs), str(credentials))
    return {
        "ok": bool(res.ok),
        "status": int(res.status),
        "status_text": str(res.statusText),
        "text": str(res.text),
    }


async def fetch_text(url, headers=None, credentials="same-origin"):
    r = await _http(url, "GET", None, headers, credentials)
    if not r["ok"]:
        raise RuntimeError(f"HTTP {r['status']}: {r['text'] or r['status_text']}")
    return r["text"]


async def fetch_json(url, headers=None, credentials="same-origin"):
    txt = await fetch_text(url, headers, credentials)
    return _json.loads(txt) if txt.strip() else None


async def post_json(url, data=None, headers=None, credentials="same-origin"):
    r = await _http(url, "POST", {} if data is None else data, headers, credentials)
    if not r["ok"]:
        raise RuntimeError(f"HTTP {r['status']}: {r['text'] or r['status_text']}")
    return _json.loads(r["text"]) if r["text"].strip() else None


# ---- Pytml 2.7.0 Secure Code Bridge ----------------------------------------

class SecureError(RuntimeError):
    """Raised when a secure external Python endpoint rejects or fails a request."""


class SecureBridge:
    """Exchange data/values with external Python code without disclosing its source code."""

    def __init__(self, endpoint, token=None, headers=None, credentials="same-origin", unwrap=True):
        self.endpoint = str(endpoint)
        self.token = str(token) if token else None
        self.headers = dict(headers or {})
        self.credentials = str(credentials)
        self.unwrap = bool(unwrap)
        self.last_response = None

    def _headers(self, extra=None):
        hdrs = dict(self.headers)
        if self.token and not any(k.lower() == "authorization" for k in hdrs):
            hdrs["Authorization"] = f"Bearer {self.token}"
        if extra:
            hdrs.update(extra)
        return hdrs

    def _parse(self, resp, unwrap=None):
        text = resp["text"]
        parsed = None
        if text.strip():
            try:
                parsed = _json.loads(text)
            except Exception:
                parsed = text
        self.last_response = parsed
        if not resp["ok"]:
            msg = parsed.get("error") if isinstance(parsed, dict) and "error" in parsed else (text or resp["status_text"])
            raise SecureError(f"Secure endpoint HTTP {resp['status']}: {msg}")
        if isinstance(parsed, dict) and parsed.get("ok") is False:
            raise SecureError(str(parsed.get("error") or "Secure endpoint rejected request"))
        do_unwrap = self.unwrap if unwrap is None else bool(unwrap)
        if do_unwrap and isinstance(parsed, dict):
            if "result" in parsed:
                return parsed["result"]
            if "data" in parsed and "ok" in parsed:
                return parsed["data"]
        return parsed

    async def send(self, data=None, action=None, headers=None, unwrap=None, **kwargs):
        """Send values to external Python code and receive its output without code disclosure."""
        payload_data = dict(data) if isinstance(data, dict) else data
        if kwargs:
            if payload_data is None:
                payload_data = dict(kwargs)
            elif isinstance(payload_data, dict):
                payload_data.update(kwargs)
            else:
                payload_data = {"value": payload_data, **kwargs}
        body = {"data": {} if payload_data is None else payload_data}
        if action is not None:
            body["action"] = str(action)
        resp = await _http(self.endpoint, "POST", body, self._headers(headers), self.credentials)
        return self._parse(resp, unwrap=unwrap)

    async def receive(self, action=None, headers=None, unwrap=None, **params):
        """Receive values from external Python code via GET without disclosing code."""
        query = dict(params)
        if action is not None:
            query["action"] = str(action)
        url = self.endpoint
        if query:
            sep = "&" if "?" in url else "?"
            if _urlencode is not None:
                qs = _urlencode(query)
            else:
                qs = "&".join(str(k) + "=" + str(js.encodeURIComponent(str(v))) for k, v in query.items())
            url = f"{url}{sep}{qs}"
        resp = await _http(url, "GET", None, self._headers(headers), self.credentials)
        return self._parse(resp, unwrap=unwrap)

    async def call(self, action, **kwargs):
        """Invoke a named action on the external Python endpoint with keyword values."""
        return await self.send(data=kwargs, action=str(action))

    def __getattr__(self, action):
        if action.startswith("_") or action in ("then", "catch", "finally", "toJSON"):
            raise AttributeError(action)
        async def _remote(*args, **kwargs):
            if args and len(args) == 1 and isinstance(args[0], dict) and not kwargs:
                return await self.send(data=args[0], action=action)
            if args:
                return await self.send(data={"args": list(args), **kwargs}, action=action)
            return await self.call(action, **kwargs)
        return _remote


def secure(endpoint, token=None, headers=None, credentials="same-origin", unwrap=True):
    """Create a SecureBridge to exchange values with undisclosed external Python code."""
    return SecureBridge(endpoint, token=token, headers=headers, credentials=credentials, unwrap=unwrap)


async def secure_send(endpoint, data=None, action=None, token=None, headers=None, credentials="same-origin", unwrap=True, **kwargs):
    return await SecureBridge(endpoint, token=token, headers=headers, credentials=credentials, unwrap=unwrap).send(data=data, action=action, **kwargs)


async def secure_receive(endpoint, action=None, token=None, headers=None, credentials="same-origin", unwrap=True, **params):
    return await SecureBridge(endpoint, token=token, headers=headers, credentials=credentials, unwrap=unwrap).receive(action=action, **params)


async def secure_call(endpoint, action, token=None, headers=None, credentials="same-origin", unwrap=True, **kwargs):
    return await SecureBridge(endpoint, token=token, headers=headers, credentials=credentials, unwrap=unwrap).call(action, **kwargs)


def _register_secure(name, endpoint, token=None):
    bridge = SecureBridge(endpoint, token=token or None)
    if name:
        _secure_bridges[str(name)] = bridge
    if 'remote' not in _secure_bridges:
        _secure_bridges['remote'] = bridge
    return bridge


def _build_sealed_bridge(source, worker_name=None):
    import textwrap as _textwrap
    ns = {'__name__': '__pytml_worker__' if worker_name else '__pytml_sealed__'}
    exposed = set()

    def expose(fn):
        exposed.add(fn.__name__)
        return fn

    ns['expose'] = expose
    _pmod = __import__('pytml')
    ns['pytml'] = _pmod
    if worker_name is not None:
        class _FallbackWorkerUI:
            def text(self, t, v): _pmod.get(str(t)).text = '' if v is None else str(v)
            def html(self, t, v): _pmod.get(str(t)).html = '' if v is None else str(v)
            def value(self, t, v): _pmod.get(str(t)).value = '' if v is None else str(v)
            def css(self, t, styles, val=None): _pmod.get(str(t)).css(styles, val)
            def show(self, t): _pmod.get(str(t)).show()
            def hide(self, t): _pmod.get(str(t)).hide()
            async def get(self, t, prop='value'): return getattr(_pmod.get(str(t)), str(prop))
            def sync_get(self, t, prop='value'): return getattr(_pmod.get(str(t)), str(prop))
        def _fb_emit(ev, data=None):
            _dispatch_worker_event(worker_name, str(ev), _json.dumps(data))
        ns['ui'] = _FallbackWorkerUI()
        ns['say'] = _pmod.say
        ns['emit'] = _fb_emit
        ns['progress'] = lambda v, label=None: _fb_emit('progress', {'value': v, 'label': label})
        ns['download'] = _pmod.download
    code_obj = compile(_textwrap.dedent(str(source)), '<worker>' if worker_name else '<sealed>', 'exec')
    del source
    exec(code_obj, ns, ns)
    del code_obj

    def _call_sync_or_async(fn, data, is_kwargs=False):
        if isinstance(data, dict) and '__posargs__' in data:
            pos = data['__posargs__']
            kw = data.get('__kw__') or {}
            return fn(*pos, **kw)
        if is_kwargs and isinstance(data, dict):
            return fn(**data)
        if isinstance(data, dict):
            try:
                sig = _inspect.signature(fn)
                params = list(sig.parameters.values())
                if len(params) == 1 and params[0].kind in (params[0].POSITIONAL_OR_KEYWORD, params[0].POSITIONAL_ONLY) and params[0].name not in data:
                    return fn(data)
                return fn(**data)
            except (TypeError, ValueError):
                return fn(data)
        if data is None:
            return fn()
        return fn(data)

    async def _invoke(action, data, method='POST'):
        act = str(action) if action is not None else ''
        if act:
            if act.startswith('_') or (exposed and act not in exposed):
                raise SecureError(f"Sealed action '{act}' is not exposed")
            target = ns.get(act)
            if callable(target):
                res = _call_sync_or_async(target, data, isinstance(data, dict) and method == 'GET')
                if _inspect.isawaitable(res):
                    res = await res
                return res
            handler = ns.get('handle')
            if callable(handler):
                res = handler(act, data)
                if _inspect.isawaitable(res):
                    res = await res
                return res
            raise SecureError(f"Unknown sealed action '{act}'")

        fn_name = 'on_receive' if method == 'GET' else 'on_send'
        fallback_name = 'status' if method == 'GET' else 'handle'
        fn = ns.get(fn_name) or ns.get(fallback_name)
        if not callable(fn):
            raise SecureError("Sealed module must define handle(action, data), on_send(data), on_receive(), or public functions")
        res = fn('default', data) if fn is ns.get('handle') else _call_sync_or_async(fn, data, isinstance(data, dict) and method == 'GET')
        if _inspect.isawaitable(res):
            res = await res
        return res

    class SealedBridge:
        """Isolated in-browser bytecode sandbox: exchanges values without disclosing source or globals."""

        def __init__(self):
            self._listeners = {}

        def on(self, event_name, callback=None):
            ev = str(event_name)
            def _reg(fn):
                self._listeners.setdefault(ev, []).append(fn)
                return fn
            return _reg if callback is None else _reg(callback)

        def _emit_local(self, event_name, data):
            for fn in list(self._listeners.get(str(event_name), ())):
                try:
                    _invoke_cb(fn, data)
                except Exception:
                    pass

        async def send(self, data=None, action=None, **kwargs):
            payload = dict(data) if isinstance(data, dict) else data
            if kwargs:
                if payload is None:
                    payload = dict(kwargs)
                elif isinstance(payload, dict):
                    payload.update(kwargs)
                else:
                    payload = {'value': payload, **kwargs}
            return await _invoke(action, payload, method='POST')

        async def receive(self, action=None, **params):
            return await _invoke(action, dict(params) if params else None, method='GET')

        async def call(self, action, **kwargs):
            return await _invoke(str(action), kwargs, method='POST')

        def __getattr__(self, action):
            if action.startswith('_') or action in ('then', 'catch', 'finally', 'toJSON'):
                raise AttributeError(action)
            async def _remote(*args, **kwargs):
                if args and len(args) == 1 and isinstance(args[0], dict) and not kwargs:
                    return await _invoke(action, args[0], method='POST')
                if args:
                    return await _invoke(action, {'__posargs__': list(args), '__kw__': kwargs}, method='POST')
                return await _invoke(action, kwargs, method='POST')
            return _remote

    return SealedBridge()


def _register_sealed(name, source, worker_fallback=False):
    bridge = _build_sealed_bridge(source, worker_name=name if worker_fallback else None)
    del source
    if name:
        _secure_bridges[str(name)] = bridge
    if 'remote' not in _secure_bridges:
        _secure_bridges['remote'] = bridge
    return bridge


async def sealed(source_or_url, key=''):
    """Load and unseal a static .pysec bundle (or sealed JSON string) into a SealedBridge."""
    src = await js.pytmlInstance.unsealBundle(str(source_or_url), str(key or ''))
    return _build_sealed_bridge(str(src))


# ---- Pytml 2.7.0 Production App Helpers & Web Worker Bridge -----------------

_error_handlers = []


def on_error(callback=None):
    """Register an app-wide Python error handler: @on_error or on_error(fn)."""
    def _reg(fn):
        _error_handlers.append(fn)
        return fn
    return _reg if callback is None else _reg(callback)


def _dispatch_python_error(message):
    for fn in list(_error_handlers):
        try:
            res = fn(str(message))
            if _is_awaitable(res):
                _spawn(res)
        except Exception:
            pass


async def install(*packages):
    """Install Pyodide/PyPI packages from Python: await install('numpy', 'pyyaml')."""
    names = []
    for p in packages:
        if isinstance(p, (list, tuple, set)):
            names.extend(str(x).strip() for x in p if str(x).strip())
        else:
            for part in str(p).replace(',', ' ').split():
                if part.strip():
                    names.append(part.strip())
    if names:
        await js.pytmlInstance.installPackages(_json.dumps(names))
    return names


async def mount(*files):
    """Fetch and mount files into the Python virtual filesystem: await mount('utils.py', 'data.csv')."""
    specs = files[0] if len(files) == 1 and isinstance(files[0], (dict, list)) else list(files)
    mounted = await js.pytmlInstance.mountFiles(_json.dumps(specs))
    return _json.loads(str(mounted)) if mounted else []


def download(filename, content, mime='text/plain;charset=utf-8'):
    """Download text, CSV, JSON, or data directly as a browser file."""
    js.pytmlInstance.download(content, str(filename), str(mime))


async def read_file(target, binary=False):
    """Read the selected file from <input type='file'> as text or bytes."""
    el = _resolve_el(target).element if not isinstance(target, str) else js.pytmlInstance.element(target).element
    res = await js.pytmlInstance.read_input_file(el, bool(binary))
    if _nil(res):
        return None
    if hasattr(res, 'to_py'):
        out = res.to_py()
    else:
        out = {'name': str(res.name), 'size': int(res.size), 'type': str(res.type)}
        if binary:
            out['bytes'] = getattr(res, 'bytes', None)
        else:
            out['text'] = str(getattr(res, 'text', ''))
    if binary and out.get('bytes') is not None:
        out['bytes'] = bytes(out['bytes'])
    return out


def params():
    """Return URL query parameters as a Python dict (?view=sales -> {'view': 'sales'})."""
    out = {}
    search = str(getattr(js.window.location, 'search', '') or '')
    if search.startswith('?'):
        search = search[1:]
    if not search:
        return out
    if _parse_qsl is not None:
        for k, v in _parse_qsl(search, keep_blank_values=True):
            out[k] = v
    else:
        for pair in search.split('&'):
            if not pair:
                continue
            k, _, v = pair.partition('=')
            out[str(js.decodeURIComponent(k.replace('+', ' ')))] = str(js.decodeURIComponent(v.replace('+', ' ')))
    return out


async def copy_text(text):
    """Copy text to the system clipboard."""
    try:
        await js.pytmlInstance.clipboard_write(str(text))
        return True
    except Exception:
        return False


class WorkerBridge:
    """Run Python logic off the main UI thread inside a dedicated Web Worker with 2-way UI/events."""

    def __init__(self, handle, name=''):
        self._h = handle
        self.name = str(name or '')
        self.mode = str(getattr(handle, 'mode', 'worker'))
        self._listeners = {}

    @property
    def is_worker(self):
        return self.mode == 'worker'

    def on(self, event_name, callback=None):
        """Listen to live worker events (e.g., @engine.on('progress')) while tasks run off-thread."""
        ev = str(event_name)
        def _reg(fn):
            self._listeners.setdefault(ev, []).append(fn)
            return fn
        return _reg if callback is None else _reg(callback)

    def _emit_local(self, event_name, data):
        for fn in list(self._listeners.get(str(event_name), ())):
            try:
                _invoke_cb(fn, data)
            except Exception:
                pass

    async def send(self, data=None, action=None, **kwargs):
        payload = dict(data) if isinstance(data, dict) else data
        if kwargs:
            if payload is None:
                payload = dict(kwargs)
            elif isinstance(payload, dict):
                payload.update(kwargs)
            else:
                payload = {'value': payload, **kwargs}
        raw = await self._h.invoke(str(action or ''), _json.dumps(payload), 'POST')
        return _json.loads(str(raw)) if raw is not None else None

    async def receive(self, action=None, **query):
        raw = await self._h.invoke(str(action or ''), _json.dumps(dict(query) if query else None), 'GET')
        return _json.loads(str(raw)) if raw is not None else None

    async def call(self, action, **kwargs):
        return await self.send(data=kwargs, action=str(action))

    def terminate(self):
        if hasattr(self._h, 'terminate'):
            self._h.terminate()

    def __getattr__(self, action):
        if action.startswith('_') or action in ('then', 'catch', 'finally', 'toJSON'):
            raise AttributeError(action)
        async def _remote(*args, **kwargs):
            if args and len(args) == 1 and isinstance(args[0], dict) and not kwargs:
                return await self.send(data=args[0], action=action)
            if args:
                return await self.send(data={'__posargs__': list(args), '__kw__': kwargs}, action=action)
            return await self.call(action, **kwargs)
        return _remote


def _register_worker(name, handle):
    bridge = WorkerBridge(handle, name=name)
    if name:
        _secure_bridges[str(name)] = bridge
    return bridge


def _dispatch_worker_event(name, event_name, data_json):
    bridge = _secure_bridges.get(str(name))
    if bridge is None or not hasattr(bridge, '_emit_local'):
        return
    try:
        data = _json.loads(str(data_json)) if data_json else None
    except Exception:
        data = str(data_json)
    bridge._emit_local(str(event_name), data)


version = '2.7.2'
pyodide_version = '314.0.8'

# ---- Pytml Game Kit (lazy) ---------------------------------------------------
_GAME_NAMES = frozenset(['Animation', 'Canvas', 'Controls', 'DPad', 'Gamepad', 'HighScores', 'Image', 'Keyboard', 'Loop', 'Music', 'Rect', 'Sound', 'SoundHandle', 'SpriteSheet', 'TouchButton', 'Vec2', 'approach', 'audio', 'beep', 'circle_overlap', 'clamp', 'connected_gamepads', 'controls', 'delete_game', 'distance', 'dpad', 'exit_fullscreen', 'fullscreen', 'gamepad', 'keys', 'lerp', 'load_game', 'load_image', 'load_images', 'load_sound', 'loop', 'music', 'on_gamepad_connected', 'on_gamepad_disconnected', 'rect_overlap', 'save_game', 'sfx', 'sign', 'touch_button', 'vibrate'])
_game_source = ''

def _install_game(source):
    """Register pytml.game. The Game Kit is compiled only when first used."""
    import sys as _sys
    import types as _types
    global _game_source, game
    _game_source = source

    class _LazyGame(_types.ModuleType):
        def __getattr__(self, name):
            if name.startswith('__') or self.__dict__.get('_loaded'):
                raise AttributeError(name)
            self.__dict__['_loaded'] = True
            try:
                exec(compile(_game_source, 'pytml/game.py', 'exec'), self.__dict__)
            except BaseException:
                self.__dict__['_loaded'] = False
                raise
            try:
                return self.__dict__[name]
            except KeyError:
                raise AttributeError(name) from None

    game = _LazyGame('pytml.game')
    game.__package__ = 'pytml'
    _sys.modules['pytml.game'] = game

def __getattr__(name):
    if name in _GAME_NAMES:
        value = getattr(game, name)
        globals()[name] = value
        return value
    raise AttributeError(f"module 'pytml' has no attribute '{name}'")

def _bind_all_dom(namespace):
    elements = {}
    nodes = js.document.querySelectorAll('[id]')
    node_list = [nodes.item(i) for i in range(int(nodes.length))] if hasattr(nodes, 'length') and hasattr(nodes, 'item') else list(nodes)
    for obj in node_list:
        if obj.hasAttribute('data-pytml-secure'):
            continue
        name = str(obj.id)
        if name.isidentifier():
            elements[name] = Element(obj)
            if name not in namespace:
                namespace[name] = elements[name]
    class _Elements:
        def __getattr__(self, name):
            try:
                return elements[name]
            except KeyError as exc:
                raise AttributeError(name) from exc
        def __getitem__(self, name):
            try:
                return elements[str(name)]
            except KeyError as exc:
                raise KeyError(name) from exc
    namespace['elements'] = _Elements()
    namespace['document'] = js.document
    namespace['window'] = js.window
    namespace['console'] = js.console
    namespace['pytml'] = __import__('pytml')
    for bname, bridge in _secure_bridges.items():
        if bname.isidentifier():
            namespace.setdefault(bname, bridge)
    for hname, hval in (
        ('on', on),
        ('every', every),
        ('after', after),
        ('ask', ask),
        ('say', say),
        ('save', save),
        ('load', load),
        ('forget', forget),
        ('get', get),
        ('sleep', sleep),
        ('fetch_json', fetch_json),
        ('post_json', post_json),
        ('fetch_text', fetch_text),
        ('secure', secure),
        ('sealed', sealed),
        ('secure_send', secure_send),
        ('secure_receive', secure_receive),
        ('secure_call', secure_call),
        ('install', install),
        ('mount', mount),
        ('download', download),
        ('read_file', read_file),
        ('params', params),
        ('copy_text', copy_text),
        ('on_error', on_error),
    ):
        namespace.setdefault(hname, hval)
`;

  function installEarlyPythonHide() {
    if (typeof document === 'undefined') return;
    if (document.getElementById('pytml-early-hide')) return;
    const style = document.createElement('style');
    style.id = 'pytml-early-hide';
    style.textContent = 'py,py0,py1,py2,py3,py4,py5,py6,py7,py8,py9,py10,py11,py12,py13,py14,py15,py16,py17,py18,py19,py20,py21,py22,py23,py24,py25,py26,py27,py28,py29,py30,py31,py32,py33,py34,py35,py36,py37,py38,py39,py40,py41,py42,py43,py44,py45,py46,py47,py48,py49,py50,py51,py52,py53,py54,py55,py56,py57,py58,py59,py60,py61,py62,py63,py64,py65,py66,py67,py68,py69,py70,py71,py72,py73,py74,py75,py76,py77,py78,py79,py80,py81,py82,py83,py84,py85,py86,py87,py88,py89,py90,py91,py92,py93,py94,py95,py96,py97,py98,py99,py100 { display:none !important; }';
    (document.head || document.documentElement).appendChild(style);
  }

  function normalizeEvent(event) {
    const target = event?.currentTarget || event?.target || null;
    const rect = target?.getBoundingClientRect ? target.getBoundingClientRect() : null;
    const detail = event?.detail || {};
    return {
      type: event?.type || '',
      x: Number(event?.clientX ?? detail.x ?? 0),
      y: Number(event?.clientY ?? detail.y ?? 0),
      clientX: Number(event?.clientX ?? detail.x ?? 0),
      clientY: Number(event?.clientY ?? detail.y ?? 0),
      dx: Number(event?.movementX ?? detail.dx ?? 0),
      dy: Number(event?.movementY ?? detail.dy ?? 0),
      deltaX: Number(event?.deltaX ?? 0),
      deltaY: Number(event?.deltaY ?? 0),
      key: event?.key || '',
      code: event?.code || '',
      button: Number(event?.button ?? 0),
      buttons: Number(event?.buttons ?? 0),
      pointerId: Number(event?.pointerId ?? 0),
      pointerType: event?.pointerType || '',
      value: event?.target?.value ?? '',
      checked: !!event?.target?.checked,
      scrollTop: Number(event?.target?.scrollTop ?? 0),
      scrollLeft: Number(event?.target?.scrollLeft ?? 0),
      ctrlKey: !!event?.ctrlKey,
      shiftKey: !!event?.shiftKey,
      altKey: !!event?.altKey,
      metaKey: !!event?.metaKey,
      width: Number(rect?.width ?? 0),
      height: Number(rect?.height ?? 0),
      joystick_x: detail.x,
      joystick_y: detail.y,
      magnitude: detail.magnitude,
      angle: detail.angle,
      active: detail.active
    };
  }

  // Inline UI syntax supported inside <py>, <py1>, <py2>, ... blocks.
  // Supports numbered tags (<btn1>, <input1>, <txt1>, <out1>, <box1>, <num1>, <slider1>)
  // and beginner-friendly unnumbered/named tags (<btn id="go">, <txt id="name">, <out id="res">).
  // Non-UI text nodes are preserved, including indentation.
  const PY_INLINE_UI = /^(btn|input|txt|out|box|num|slider)(\d*)$/i;

  function copyInlineAttributes(source, target, kind) {
    for (const attr of Array.from(source.attributes || [])) {
      const name = attr.name.toLowerCase();
      if (name === 'id') continue;
      if ((kind === 'txt' || kind === 'out' || kind === 'box' || kind === 'num' || kind === 'slider') && name === 'type') continue;
      target.setAttribute(attr.name, attr.value);
    }
  }


  // --- Game Kit: audio engine -------------------------------------------------
  // Web Audio based. Sounds can overlap, and a retro synthesizer provides
  // ready-made effects (coin, jump, hit, explosion...) with no asset files.
  const SFX_PRESETS = {
    coin:      [{ f: 988, to: 988, t: 0.00, d: 0.08, w: 'square' }, { f: 1319, to: 1319, t: 0.07, d: 0.22, w: 'square' }],
    jump:      [{ f: 240, to: 560, t: 0, d: 0.16, w: 'square' }],
    blip:      [{ f: 660, to: 660, t: 0, d: 0.05, w: 'square' }],
    laser:     [{ f: 1000, to: 180, t: 0, d: 0.18, w: 'sawtooth' }],
    hit:       [{ f: 220, to: 60, t: 0, d: 0.14, w: 'square' }, { noise: true, t: 0, d: 0.09, v: 0.5 }],
    explosion: [{ noise: true, t: 0, d: 0.7, v: 0.9, sweep: [1800, 80] }, { f: 90, to: 30, t: 0, d: 0.5, w: 'sawtooth', v: 0.4 }],
    powerup:   [{ f: 392, to: 392, t: 0, d: 0.08, w: 'square' }, { f: 523, to: 523, t: 0.08, d: 0.08, w: 'square' }, { f: 659, to: 659, t: 0.16, d: 0.08, w: 'square' }, { f: 784, to: 1046, t: 0.24, d: 0.2, w: 'square' }],
    error:     [{ f: 300, to: 100, t: 0, d: 0.3, w: 'sawtooth' }],
    lose:      [{ f: 392, to: 392, t: 0, d: 0.15, w: 'triangle' }, { f: 330, to: 330, t: 0.15, d: 0.15, w: 'triangle' }, { f: 262, to: 130, t: 0.3, d: 0.4, w: 'triangle' }],
    win:       [{ f: 523, to: 523, t: 0, d: 0.12, w: 'square' }, { f: 659, to: 659, t: 0.12, d: 0.12, w: 'square' }, { f: 784, to: 784, t: 0.24, d: 0.12, w: 'square' }, { f: 1046, to: 1046, t: 0.36, d: 0.35, w: 'square' }]
  };

  class PytmlAudio {
    constructor() {
      this.ctx = null;
      this.master = null;
      this._volume = 1;
      this._muted = false;
      this.buffers = new Map();   // url -> AudioBuffer
      this.elements = new Map();  // url -> HTMLAudioElement (fallback, e.g. file://)
      this.playing = new Map();   // handle -> { stop() }
      this._next = 1;
      this._noise = null;
      this._unlockHooked = false;
    }
    get available() { return !!(global.AudioContext || global.webkitAudioContext); }
    _ensure() {
      if (!this.available) return null;
      if (!this.ctx) {
        const Ctor = global.AudioContext || global.webkitAudioContext;
        this.ctx = new Ctor();
        this.master = this.ctx.createGain();
        this.master.gain.value = this._muted ? 0 : this._volume;
        this.master.connect(this.ctx.destination);
      }
      if (this.ctx.state === 'suspended') { try { this.ctx.resume(); } catch (_) {} }
      return this.ctx;
    }
    // Browsers block audio until the first user gesture; resume on the first one.
    hookUnlock() {
      if (this._unlockHooked || typeof document === 'undefined') return;
      this._unlockHooked = true;
      const unlock = () => {
        this._ensure();
        for (const type of ['pointerdown', 'keydown', 'touchend']) document.removeEventListener(type, unlock, true);
      };
      for (const type of ['pointerdown', 'keydown', 'touchend']) document.addEventListener(type, unlock, true);
    }
    get volume() { return this._volume; }
    set volume(v) { this._volume = Math.max(0, Math.min(1, Number(v) || 0)); this._applyMaster(); }
    get muted() { return this._muted; }
    set muted(v) { this._muted = !!v; this._applyMaster(); }
    _applyMaster() { if (this.master) this.master.gain.value = this._muted ? 0 : this._volume; }

    async load(url) {
      url = String(url);
      if (this.buffers.has(url) || this.elements.has(url)) return url;
      const ctx = this._ensure();
      if (ctx) {
        try {
          const response = await fetch(url);
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const data = await response.arrayBuffer();
          const buffer = await new Promise((resolve, reject) => {
            const p = ctx.decodeAudioData(data, resolve, reject);
            if (p && p.then) p.then(resolve, reject);
          });
          this.buffers.set(url, buffer);
          return url;
        } catch (_) { /* fall through to <audio> (works on file:// too) */ }
      }
      if (typeof Audio === 'undefined') throw new Error(`Could not load sound: ${url}`);
      await new Promise((resolve, reject) => {
        const el = new Audio();
        el.preload = 'auto';
        el.oncanplaythrough = () => resolve();
        el.onerror = () => reject(new Error(`Could not load sound: ${url}`));
        el.src = url;
        this.elements.set(url, el);
        el.load();
      }).catch((e) => { this.elements.delete(url); throw e; });
      return url;
    }

    play(url, volume = 1, loop = false, rate = 1, pan = 0) {
      url = String(url);
      const handle = this._next++;
      const ctx = this._ensure();
      const buffer = this.buffers.get(url);
      if (ctx && buffer) {
        const src = ctx.createBufferSource();
        src.buffer = buffer; src.loop = !!loop; src.playbackRate.value = Number(rate) || 1;
        const gain = ctx.createGain(); gain.gain.value = Math.max(0, Number(volume));
        let tail = gain;
        src.connect(gain);
        if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, Number(pan))); gain.connect(p); tail = p; }
        tail.connect(this.master);
        src.onended = () => this.playing.delete(handle);
        src.start();
        this.playing.set(handle, { stop: () => { try { src.stop(); } catch (_) {} } });
        return handle;
      }
      const base = this.elements.get(url);
      if (base) {
        const el = base.cloneNode(true);
        el.volume = Math.max(0, Math.min(1, Number(volume) * (this._muted ? 0 : this._volume)));
        el.loop = !!loop; el.playbackRate = Number(rate) || 1;
        el.onended = () => this.playing.delete(handle);
        const p = el.play(); if (p && p.catch) p.catch(() => {});
        this.playing.set(handle, { stop: () => { try { el.pause(); } catch (_) {} } });
        return handle;
      }
      return 0;
    }
    stop(handle) {
      const item = this.playing.get(Number(handle));
      if (item) { item.stop(); this.playing.delete(Number(handle)); }
    }
    stopAll() { for (const [h, item] of Array.from(this.playing)) { item.stop(); this.playing.delete(h); } }

    _noiseBuffer() {
      if (this._noise) return this._noise;
      const ctx = this.ctx, length = Math.floor(ctx.sampleRate * 1);
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate), data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      return (this._noise = buffer);
    }

    // One synthesized voice: oscillator (or noise) with a fast attack and decay.
    voice(spec, volume = 0.25, startAt = 0) {
      const ctx = this._ensure();
      if (!ctx) return 0;
      const t0 = ctx.currentTime + (spec.t || 0) + startAt, dur = Math.max(0.01, spec.d || 0.1);
      const gain = ctx.createGain(), peak = Math.max(0, volume * (spec.v ?? 1));
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(peak, t0 + Math.min(0.01, dur / 4));
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      let node;
      if (spec.noise) {
        node = ctx.createBufferSource(); node.buffer = this._noiseBuffer(); node.loop = true;
        if (spec.sweep && ctx.createBiquadFilter) {
          const filter = ctx.createBiquadFilter(); filter.type = 'lowpass';
          filter.frequency.setValueAtTime(spec.sweep[0], t0);
          filter.frequency.exponentialRampToValueAtTime(Math.max(20, spec.sweep[1]), t0 + dur);
          node.connect(filter); filter.connect(gain);
        } else node.connect(gain);
      } else {
        node = ctx.createOscillator(); node.type = spec.w || 'square';
        node.frequency.setValueAtTime(Math.max(1, spec.f || 440), t0);
        if (spec.to && spec.to !== spec.f) node.frequency.exponentialRampToValueAtTime(Math.max(1, spec.to), t0 + dur);
        node.connect(gain);
      }
      gain.connect(this.master);
      node.start(t0); node.stop(t0 + dur + 0.02);
      return 1;
    }
    tone(freq = 440, ms = 120, wave = 'square', volume = 0.25, slide = 0) {
      const f = Math.max(1, Number(freq) || 440);
      return this.voice({ f, to: slide ? Math.max(1, f + Number(slide)) : f, d: (Number(ms) || 120) / 1000, w: wave }, Number(volume));
    }
    preset(name, volume = 0.25) {
      const spec = SFX_PRESETS[String(name)];
      if (!spec) throw new Error(`Unknown sound effect "${name}". Available: ${Object.keys(SFX_PRESETS).join(', ')}`);
      for (const voice of spec) this.voice(voice, Number(volume));
      return 1;
    }
    presetNames() { return Object.keys(SFX_PRESETS); }
  }

  function _getCrypto() {
    if (typeof globalThis !== 'undefined' && globalThis.crypto) return globalThis.crypto;
    if (global && global.crypto) return global.crypto;
    return null;
  }

  function _randomBytes(n) {
    const out = new Uint8Array(n);
    const c = _getCrypto();
    if (c && typeof c.getRandomValues === 'function') {
      c.getRandomValues(out);
    } else {
      for (let i = 0; i < n; i++) out[i] = Math.floor(Math.random() * 256);
    }
    return out;
  }

  function _toBase64(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function _fromBase64(str) {
    const bin = atob(str);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function _deriveStream(seedBytes, len) {
    let s1 = 0x811c9dc5;
    let s2 = 0x9e3779b9;
    const tag = [80, 121, 116, 109, 108, 45, 50, 46, 55];
    for (let i = 0; i < tag.length; i++) {
      s1 = Math.imul(s1 ^ tag[i], 0x01000193) >>> 0;
      s2 = (s2 + Math.imul(tag[i] + i, 0x85ebca6b)) >>> 0;
    }
    for (let i = 0; i < seedBytes.length; i++) {
      s1 = Math.imul(s1 ^ seedBytes[i], 0x01000193) >>> 0;
      s2 = Math.imul(s2 ^ ((seedBytes[i] + i) & 255), 0xc2b2ae35) >>> 0;
    }
    const out = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      s1 = (s1 + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s1 ^ (s1 >>> 15), 1 | s1);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      s2 = Math.imul(s2 ^ (s2 >>> 13), 0x27d4eb2d) >>> 0;
      out[i] = ((t ^ (t >>> 14) ^ s2) >>> ((i & 3) * 8)) & 0xff;
    }
    return out;
  }

  function _fnvTag(bytes) {
    let h = 0x811c9dc5;
    for (let i = 0; i < bytes.length; i++) {
      h = Math.imul(h ^ bytes[i], 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
  }

  function _utf8Encode(str) {
    const TE = typeof TextEncoder !== 'undefined' ? TextEncoder : globalThis.TextEncoder;
    if (TE) return new TE().encode(String(str));
    const bin = unescape(encodeURIComponent(String(str)));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function _utf8Decode(bytes) {
    const TD = typeof TextDecoder !== 'undefined' ? TextDecoder : globalThis.TextDecoder;
    if (TD) return new TD().decode(bytes);
    let bin = '';
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
    return decodeURIComponent(escape(bin));
  }

  async function _derivePbkdf2Key(subtle, passphrase, salt, usage) {
    const base = await subtle.importKey('raw', _utf8Encode(passphrase), 'PBKDF2', false, ['deriveKey']);
    return await subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
      base,
      { name: 'AES-GCM', length: 256 },
      false,
      [usage]
    );
  }

  async function sealBundlePayload(source, options = {}) {
    const plain = _utf8Encode(source);
    const keyStr = options.key ? String(options.key) : '';
    const subtle = options.portable ? null : _getCrypto()?.subtle;

    if (subtle) {
      const iv = _randomBytes(12);
      if (keyStr) {
        const salt = _randomBytes(16);
        const aesKey = await _derivePbkdf2Key(subtle, keyStr, salt, 'encrypt');
        const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, plain));
        return {
          magic: 'pytml-sealed-v1',
          alg: 'AES-GCM-PBKDF2',
          salt: _toBase64(salt),
          iv: _toBase64(iv),
          data: _toBase64(ct)
        };
      }
      const rawKey = _randomBytes(32);
      const mask = _randomBytes(16);
      const pad = _deriveStream(mask, 32);
      const wrapped = new Uint8Array(32);
      for (let i = 0; i < 32; i++) wrapped[i] = rawKey[i] ^ pad[i];
      const aesKey = await subtle.importKey('raw', rawKey, 'AES-GCM', false, ['encrypt']);
      const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, plain));
      return {
        magic: 'pytml-sealed-v1',
        alg: 'AES-GCM',
        iv: _toBase64(iv),
        m: _toBase64(mask),
        k: _toBase64(wrapped),
        data: _toBase64(ct)
      };
    }

    const salt = _randomBytes(16);
    const keyBytes = keyStr ? _utf8Encode(keyStr) : new Uint8Array(0);
    const seed = new Uint8Array(salt.length + keyBytes.length);
    seed.set(salt, 0);
    seed.set(keyBytes, salt.length);
    const stream = _deriveStream(seed, plain.length);
    const out = new Uint8Array(plain.length);
    for (let i = 0; i < plain.length; i++) out[i] = plain[i] ^ stream[i];
    return {
      magic: 'pytml-sealed-v1',
      alg: 'SEAL-XOR-V1',
      locked: !!keyStr,
      salt: _toBase64(salt),
      tag: _fnvTag(plain),
      data: _toBase64(out)
    };
  }

  async function unsealBundlePayload(bundle, key = '') {
    const keyStr = key ? String(key) : '';
    const alg = bundle?.alg;

    if (alg === 'AES-GCM-PBKDF2' || alg === 'AES-GCM') {
      const subtle = _getCrypto()?.subtle;
      if (!subtle) {
        throw new Error('WebCrypto is unavailable on this origin; use HTTPS/localhost or re-seal with --portable.');
      }
      const iv = _fromBase64(bundle.iv);
      const ct = _fromBase64(bundle.data);
      let aesKey;
      if (alg === 'AES-GCM-PBKDF2') {
        if (!keyStr) throw new Error('This sealed Pytml bundle requires a key (data-key="...").');
        aesKey = await _derivePbkdf2Key(subtle, keyStr, _fromBase64(bundle.salt), 'decrypt');
      } else {
        const mask = _fromBase64(bundle.m);
        const wrapped = _fromBase64(bundle.k);
        const pad = _deriveStream(mask, wrapped.length);
        const rawKey = new Uint8Array(wrapped.length);
        for (let i = 0; i < wrapped.length; i++) rawKey[i] = wrapped[i] ^ pad[i];
        aesKey = await subtle.importKey('raw', rawKey, 'AES-GCM', false, ['decrypt']);
      }
      const plain = await subtle.decrypt({ name: 'AES-GCM', iv }, aesKey, ct);
      return _utf8Decode(plain);
    }

    if (alg === 'SEAL-XOR-V1') {
      if (bundle.locked && !keyStr) {
        throw new Error('This sealed Pytml bundle requires a key (data-key="...").');
      }
      const salt = _fromBase64(bundle.salt);
      const data = _fromBase64(bundle.data);
      const keyBytes = keyStr ? _utf8Encode(keyStr) : new Uint8Array(0);
      const seed = new Uint8Array(salt.length + keyBytes.length);
      seed.set(salt, 0);
      seed.set(keyBytes, salt.length);
      const stream = _deriveStream(seed, data.length);
      const plain = new Uint8Array(data.length);
      for (let i = 0; i < data.length; i++) plain[i] = data[i] ^ stream[i];
      if (bundle.tag && _fnvTag(plain) !== bundle.tag) {
        throw new Error('Failed to unseal Pytml bundle (invalid key or corrupted data).');
      }
      return _utf8Decode(plain);
    }

    throw new Error(`Unsupported sealed bundle algorithm: ${alg}`);
  }

  function dedentSource(src) {
    const lines = String(src || '').replace(/\r\n?/g, '\n').split('\n');
    while (lines.length && !lines[0].trim()) lines.shift();
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    let indent = Infinity;
    for (const line of lines) {
      if (!line.trim()) continue;
      const m = line.match(/^(\s*)/);
      if (m && m[1].length < indent) indent = m[1].length;
    }
    if (!Number.isFinite(indent) || indent === 0) return lines.join('\n');
    return lines.map((line) => (line.trim() ? line.slice(indent) : '')).join('\n');
  }

  function transformMicroPythonInputCalls(code) {
    return String(code).replace(/(^|[^.\w])(?!await\s)\b(ask|input)\s*\(/g, (full, prefix, fn, offset, whole) => {
      const before = whole.slice(0, offset);
      const lineStart = before.lastIndexOf('\n') + 1;
      const linePrefix = whole.slice(lineStart, offset);
      if (/^\s*#|await\s+$/.test(linePrefix)) return full;
      return `${prefix}await ${fn}(`;
    });
  }

  class Pytml {
    constructor(options = {}) {
      this.version = VERSION;
      this.pyodideVersion = PYODIDE_VERSION;
      this.micropythonVersion = MICROPYTHON_VERSION;
      this.options = {
        pyodideVersion: PYODIDE_VERSION,
        pyodideIndexURL: PYODIDE_INDEX,
        micropythonVersion: MICROPYTHON_VERSION,
        micropythonIndexURL: MICROPYTHON_INDEX,
        micropythonURL: MICROPYTHON_URL,
        autoOutput: options.autoOutput === true,
        cache: options.cache,
        persist: options.persist,
        loadPackagesFromImports: options.loadPackagesFromImports !== false,
        ...options
      };
      this.runtime = 'pyodide';
      this.pyodide = null;
      this.micropython = null;
      this.outputContainer = null;
      this.statusElement = null;
      this.ready = false;
      this.readyPromise = null;
      this.programs = new Map();
      this._callbackRegistry = new Map();
      this._intervals = new Map();
      this._timeouts = new Map();
      this._joystickState = new WeakMap();
      this._touchState = new WeakMap();
      this._installedPackages = new Set();
      this._mountedFiles = new Set();
      this._workers = [];
      this._inErrorDispatch = false;
      this.audio = new PytmlAudio();
    }

    detectRuntime() {
      const configured = normalizeRuntimeName(this.options.runtime || CONFIG.runtime);
      if (configured !== 'auto') return configured;
      const blocks = this.findPythonBlocks();
      if (!blocks.length) return 'pyodide';
      const needsPyodide = blocks.some((b) => b.runtime === 'pyodide' || (b.packages && b.packages.length && !b.worker));
      if (needsPyodide) return 'pyodide';
      const allFast = blocks.every((b) => b.fast || b.runtime === 'micropython' || b.worker);
      return allFast && blocks.some((b) => b.fast || b.runtime === 'micropython') ? 'micropython' : 'pyodide';
    }

    async start() {
      if (!this.readyPromise) this.readyPromise = this._start();
      return this.readyPromise;
    }

    async _start() {
      preconnect();
      installBootState();
      this.installStyles();

      this.runtime = this.detectRuntime();

      // Always use the remote Pyodide/MicroPython CDN from file:// pages.
      const indexURL = this.runtime === 'micropython'
        ? (IS_FILE_PROTOCOL ? MICROPYTHON_INDEX : this.options.micropythonIndexURL)
        : (IS_FILE_PROTOCOL ? PYODIDE_INDEX : this.options.pyodideIndexURL);

      // Persistent cache: serve Pyodide/MicroPython WASM files from Cache Storage
      // after the first load. Silently falls back to the network if unavailable.
      const cacheWanted = this.options.cache !== false && CONFIG.cache !== false;
      let warm = false;
      if (cacheWanted && installPyodideCache(indexURL)) {
        if (this.runtime === 'micropython') {
          setBootMessage('Starting Python (fast MicroPython WASM)…');
        } else {
          warm = await isCoreCached(indexURL);
          setBootMessage(warm ? 'Starting Python from cache…' : 'Loading Python (first visit only, cached afterwards)…');
        }
        dropOldCaches();
        if (this.options.persist === true || CONFIG.persist === true) PytmlCache.persist();
      }
      this.cacheWarm = warm;

      if (this.runtime === 'micropython') {
        this.micropython = await this.loadMicroPythonRuntime(indexURL);
        this.pyodide = this.micropython;
      } else {
        await this.loadPyodideScript();
        this.pyodide = await global.loadPyodide({ indexURL });
      }
      global.pyodide = this.pyodide;
      global.pytmlInstance = this;
      global.pytml = this;
      await this.installPythonModule();
      await this.setupPythonEnvironment();

      const globalFiles = parseFileSpecs(this.options.files || CONFIG.files);
      if (globalFiles.length) {
        await this.mountFiles(globalFiles);
      }

      const globalPackages = parsePackageList(this.options.packages || CONFIG.packages);
      if (globalPackages.length) {
        await this.installPackages(globalPackages);
      }
      this.ready = true;
      await this.runAllPythonScripts();
      clearBootState();
      document.dispatchEvent(new CustomEvent('pytml:ready', { detail: this }));
      return this;
    }

    async loadMicroPythonRuntime(indexURL) {
      const customLoader = this.options.micropythonLoader || CONFIG.micropythonLoader;
      const scriptURL = this.options.micropythonURL || CONFIG.micropythonURL || MICROPYTHON_URL;
      const stdout = (text) => { if (text !== undefined && text !== null) this.addOutput(String(text), false); };
      const stderr = (text) => { if (text !== undefined && text !== null) this.addOutput(String(text), true); };
      if (typeof customLoader === 'function') {
        return await customLoader({ indexURL, scriptURL, stdout, stderr });
      }
      const mod = await import(scriptURL);
      const loader = mod.loadMicroPython || mod.default?.loadMicroPython || mod.default;
      if (typeof loader !== 'function') {
        throw new Error(`MicroPython loader not found at ${scriptURL}`);
      }
      return await loader({
        url: `${indexURL}micropython.wasm`,
        stdout,
        stderr,
        linebuffer: true
      });
    }

    installStyles() {
      if (document.getElementById('pytml-runtime-style')) return;
      const style = document.createElement('style');
      style.id = 'pytml-runtime-style';
      style.textContent = DEFAULT_STYLE;
      document.head.appendChild(style);
    }

    createOutputContainer() {
      let container = document.getElementById('pytml-output');
      if (!container) {
        container = document.createElement('div');
        container.id = 'pytml-output';
        const first = this.findPythonBlocks()[0]?.element;
        if (first?.parentNode) first.parentNode.insertBefore(container, first);
        else document.body.insertBefore(container, document.body.firstChild);
      }
      container.classList.add('pytml-output');
      this.outputContainer = container;
    }

    async loadPyodideScript() {
      await preloadPyodideScript();
    }

    async installPythonModule() {
      if (this.runtime === 'micropython') {
        if (this.pyodide.FS && typeof this.pyodide.FS.writeFile === 'function') {
          this.pyodide.FS.writeFile('/pytml.py', PYTHON_MODULE);
          await this.pyodide.runPythonAsync("import sys\nfor p in ('/', '.'):\n    if p not in sys.path: sys.path.insert(0, p)\nimport pytml");
        } else {
          this.pyodide.globals.set('_pytml_module_source', PYTHON_MODULE);
          await this.pyodide.runPythonAsync(`
import sys
class _PytmlMod: pass
_m = _PytmlMod()
_m.__name__ = 'pytml'
exec(_pytml_module_source, _m.__dict__)
sys.modules['pytml'] = _m
`);
          this.pyodide.globals.delete('_pytml_module_source');
        }
        return;
      }
      this.pyodide.globals.set('_pytml_module_source', PYTHON_MODULE);
      this.pyodide.globals.set('_pytml_game_source', GAME_MODULE);
      await this.pyodide.runPythonAsync(`
import sys, types
_pytml_module = types.ModuleType('pytml')
exec(_pytml_module_source, _pytml_module.__dict__)
sys.modules['pytml'] = _pytml_module
_pytml_module._install_game(_pytml_game_source)
`);
      this.pyodide.globals.delete('_pytml_module_source');
      this.pyodide.globals.delete('_pytml_game_source');
    }

    async setupPythonEnvironment() {
      if (this.runtime === 'micropython') {
        await this.pyodide.runPythonAsync(`
import sys, builtins, pytml, js

async def _pytml_input(prompt=""):
    return await js.pytmlInstance.getUserInput(str(prompt))

builtins.input = _pytml_input
`);
        return;
      }
      const bootstrap = String.raw`
import sys, ast, builtins, pytml
import js

class _OutputRedirect:
    def __init__(self, error=False): self.error = error
    def write(self, text):
        if text: js.pytmlInstance.addOutput(str(text), self.error)
    def flush(self): pass

sys.stdout = _OutputRedirect(False)

async def _pytml_input(prompt=""):
    return await js.pytmlInstance.getUserInput(str(prompt))

builtins.input = _pytml_input

class _InputTransformer(ast.NodeTransformer):
    def visit_Await(self, node):
        if isinstance(node.value, ast.Call) and isinstance(node.value.func, ast.Name) and node.value.func.id in ("input", "ask"):
            node.value = self.generic_visit(node.value)
            return node
        return self.generic_visit(node)

    def visit_Call(self, node):
        self.generic_visit(node)
        if isinstance(node.func, ast.Name) and node.func.id in ("input", "ask"):
            return ast.copy_location(ast.Await(value=node), node)
        return node

def _pytml_transform_tree(source):
    tree = ast.parse(source)
    tree = _InputTransformer().visit(tree)
    ast.fix_missing_locations(tree)
    return tree

async def _pytml_run_source(source, isolated=False):
    import textwrap
    source = textwrap.dedent(str(source))
    tree = _pytml_transform_tree(source)
    if isolated:
        ns = {}
        pytml._bind_all_dom(ns)
        code = compile(tree, "<pytml>", "exec", flags=ast.PyCF_ALLOW_TOP_LEVEL_AWAIT)
        result = eval(code, ns, ns)
    else:
        await js.pytmlInstance.prepare_python_globals()
        code = compile(tree, "<pytml>", "exec", flags=ast.PyCF_ALLOW_TOP_LEVEL_AWAIT)
        result = eval(code, globals(), globals())
    if result is not None:
        import inspect
        if inspect.isawaitable(result):
            await result
`;
      await this.pyodide.runPythonAsync(bootstrap);
    }

    preprocessPythonBlock(el) {
      if (el.__pytmlPreprocessed) return el.__pytmlPreprocessed;

      const declarations = [];
      let code = '';
      const autoCounters = Object.create(null);
      const nextAutoId = (kind) => {
        let n = autoCounters[kind] || 1;
        while (document.getElementById(`${kind}${n}`) || declarations.some((d) => d.id === `${kind}${n}`)) n++;
        autoCounters[kind] = n + 1;
        return `${kind}${n}`;
      };

      const visit = (node) => {
        for (const child of Array.from(node.childNodes || [])) {
          if (child.nodeType === Node.TEXT_NODE) {
            code += child.nodeValue || '';
            continue;
          }
          if (child.nodeType !== Node.ELEMENT_NODE) continue;

          const tag = child.tagName?.toLowerCase?.() || '';
          const match = tag.match(PY_INLINE_UI);
          if (match) {
            const kind = match[1].toLowerCase();
            const num = match[2];
            const explicitId = (child.getAttribute('id') || '').trim();
            const id = num ? `${kind}${num}` : (explicitId || nextAutoId(kind));
            declarations.push({
              node: child,
              kind,
              id,
              content: child.textContent || ''
            });
            continue;
          }

          // Ordinary wrapper elements contribute their text to Python source.
          visit(child);
        }
      };

      visit(el);

      if (declarations.length) {
        const fragment = document.createDocumentFragment();
        for (const declaration of declarations) {
          const { node, kind, id, content } = declaration;
          const existing = document.getElementById(id);
          if (existing && existing !== el && existing !== node && !existing.hasAttribute('data-pytml-generated')) {
            throw new Error(`Pytml UI id "${id}" already exists outside its <pyN> block.`);
          }

          const tagName = kind === 'btn' ? 'button' : (kind === 'out' || kind === 'box' ? 'div' : 'input');
          const generated = document.createElement(tagName);
          if (kind === 'txt' || (kind === 'input' && !node.hasAttribute('type'))) generated.type = 'text';
          if (kind === 'num') generated.type = 'number';
          if (kind === 'slider') generated.type = 'range';
          copyInlineAttributes(node, generated, kind);
          generated.id = id;
          generated.setAttribute('data-pytml-generated', '');
          if (kind === 'out' || kind === 'box') generated.classList.add(`pytml-${kind}`);

          if (kind === 'btn' || kind === 'out' || kind === 'box') {
            if (kind === 'btn') generated.type = node.getAttribute('type') || 'button';
            if (content) generated.textContent = content;
          } else if (content.trim() && !generated.placeholder) {
            generated.placeholder = content.trim();
          }

          fragment.appendChild(generated);
          node.remove();
        }
        if (el.parentNode) el.parentNode.insertBefore(fragment, el);
      }

      const processed = {
        code,
        declarations: declarations.map(({ kind, id }) => ({ kind, id }))
      };
      el.__pytmlPreprocessed = processed;
      return processed;
    }

    findPythonBlocks() {
      const result = [];
      document.querySelectorAll('*').forEach((el) => {
        const tag = el.tagName?.toLowerCase?.() || '';
        if (PY_BLOCK.test(tag)) {
          const secureUrl = el.getAttribute('secure');
          const sealedSrc = el.getAttribute('sealed');
          const isWorker = el.hasAttribute('worker');
          const isFast = el.hasAttribute('fast');
          const rtAttr = el.getAttribute('runtime') || el.getAttribute('data-runtime') || (isFast ? 'micropython' : '');
          if (secureUrl || sealedSrc || isWorker) el.setAttribute('data-pytml-secure', '');
          el.setAttribute('data-pytml-hidden', '');
          el.hidden = true;
          const processed = this.preprocessPythonBlock(el);
          result.push({
            element: el,
            id: tag,
            src: el.getAttribute('src'),
            secure: secureUrl,
            sealed: sealedSrc,
            worker: isWorker,
            fast: isFast,
            runtime: normalizeRuntimeName(rtAttr),
            packages: parsePackageList(el.getAttribute('packages') || el.getAttribute('data-packages')),
            files: parseFileSpecs(el.getAttribute('files') || el.getAttribute('mount') || el.getAttribute('data-files')),
            sealedInline: el.getAttribute('data-seal') || el.getAttribute('data-sealed') || '',
            secureToken: el.getAttribute('data-token') || el.getAttribute('token') || '',
            sealedKey: el.getAttribute('data-key') || el.getAttribute('key') || '',
            secureName: el.getAttribute('name') || el.getAttribute('data-name') || (el.id && /^[A-Za-z_]\w*$/.test(el.id) ? el.id : ''),
            isolated: el.hasAttribute('isolated'),
            code: processed.code,
            ui: processed.declarations
          });
        }
      });
      document.querySelectorAll('script[type="text/python"]').forEach((el, index) => {
        const secureUrl = el.getAttribute('secure');
        const sealedSrc = el.getAttribute('sealed');
        const isWorker = el.hasAttribute('worker');
        const isFast = el.hasAttribute('fast');
        const rtAttr = el.getAttribute('runtime') || el.getAttribute('data-runtime') || (isFast ? 'micropython' : '');
        if (secureUrl || sealedSrc || isWorker) el.setAttribute('data-pytml-secure', '');
        result.push({
          element: el,
          id: (el.getAttribute('data-id') || el.id || `script-${index + 1}`).toLowerCase(),
          src: el.getAttribute('src'),
          secure: secureUrl,
          sealed: sealedSrc,
          worker: isWorker,
          fast: isFast,
          runtime: normalizeRuntimeName(rtAttr),
          packages: parsePackageList(el.getAttribute('packages') || el.getAttribute('data-packages')),
          files: parseFileSpecs(el.getAttribute('files') || el.getAttribute('mount') || el.getAttribute('data-files')),
          sealedInline: el.getAttribute('data-seal') || el.getAttribute('data-sealed') || '',
          secureToken: el.getAttribute('data-token') || el.getAttribute('token') || '',
          sealedKey: el.getAttribute('data-key') || el.getAttribute('key') || '',
          secureName: el.getAttribute('name') || el.getAttribute('data-name') || (el.id && /^[A-Za-z_]\w*$/.test(el.id) ? el.id : ''),
          isolated: el.hasAttribute('isolated'),
          code: el.textContent,
          ui: []
        });
      });
      return result;
    }

    async unsealBundle(bundleSourceOrUrl, key = '', inlineSeal = '') {
      const inlineText = String(inlineSeal || '').trim();
      let rawText = inlineText.startsWith('{') ? inlineText : String(bundleSourceOrUrl || '').trim();
      if (!rawText.startsWith('{')) {
        const resolved = new URL(rawText, document.baseURI);
        if (location.protocol === 'file:' && resolved.protocol === 'file:') {
          throw new Error(`Pytml cannot fetch sealed file ("${rawText}") from file://. Run "npm run seal -- <file.html> --inline" or serve over HTTP(S).`);
        }
        const candidates = [];
        if (/\.py$/i.test(resolved.pathname)) {
          const dotSec = new URL(resolved.href);
          dotSec.pathname = resolved.pathname.replace(/\.py$/i, '.pysec');
          const appendSec = new URL(resolved.href);
          appendSec.pathname = resolved.pathname + '.pysec';
          candidates.push({ url: dotSec.href, isRawPy: false }, { url: appendSec.href, isRawPy: false });
          if (typeof location !== 'undefined' && /^https?:$/i.test(location.protocol || '') && resolved.origin === location.origin) {
            const sealApi = new URL('/api/seal', location.origin);
            sealApi.searchParams.set('src', resolved.pathname);
            const sealHeaders = { 'X-Pytml-Seal': '1' };
            if (key) sealHeaders['X-Pytml-Key'] = String(key);
            candidates.push({ url: sealApi.href, isRawPy: false, headers: sealHeaders, cache: 'no-store' });
          }
          candidates.push({ url: resolved.href, isRawPy: true });
        } else {
          candidates.push({ url: resolved.href, isRawPy: false });
        }

        let fetched = null;
        let lastStatus = 0;
        for (const cand of candidates) {
          try {
            const fetchOpts = {
              credentials: IS_FILE_PROTOCOL ? 'omit' : 'same-origin',
              mode: 'cors'
            };
            if (cand.headers) fetchOpts.headers = cand.headers;
            if (cand.cache) fetchOpts.cache = cand.cache;
            const resp = await fetch(cand.url, fetchOpts);
            if (resp.ok) {
              fetched = { text: await resp.text(), ...cand };
              break;
            }
            lastStatus = resp.status;
          } catch (_) {}
        }
        if (!fetched) {
          throw new Error(`HTTP ${lastStatus || 404} while loading sealed bundle ${resolved.href}`);
        }
        const trimmed = fetched.text.trim();
        if (trimmed.startsWith('{')) {
          try {
            const parsed = JSON.parse(trimmed);
            if (parsed?.magic === 'pytml-sealed-v1') {
              return await unsealBundlePayload(parsed, key);
            }
          } catch (_) {}
        }
        if (fetched.isRawPy) {
          // Dev fallback: seal plaintext .py in memory. In static production, publish only the .pysec file generated by `npm run seal`.
          if (typeof console !== 'undefined' && console.info && /^https?:/i.test(location.protocol || '')) {
            console.info(`[Pytml] "${rawText}" was sealed in browser memory. For zero-server static production where "${rawText}" is never uploaded, run: npm run seal -- <page.html> --strip`);
          }
          const transientBundle = await sealBundlePayload(fetched.text, { key });
          return await unsealBundlePayload(transientBundle, key);
        }
        rawText = fetched.text;
      }
      const bundle = JSON.parse(rawText);
      if (bundle?.magic !== 'pytml-sealed-v1') {
        throw new Error('Invalid Pytml sealed bundle format.');
      }
      return await unsealBundlePayload(bundle, key);
    }

    async registerSecureBridge(block) {
      if (!block.secure) return;
      this.pyodide.globals.set('_pytml_sec_name', block.secureName || 'remote');
      this.pyodide.globals.set('_pytml_sec_url', block.secure);
      this.pyodide.globals.set('_pytml_sec_tok', block.secureToken || '');
      try {
        await this.pyodide.runPythonAsync('import pytml; pytml._register_secure(_pytml_sec_name, _pytml_sec_url, _pytml_sec_tok); None');
      } finally {
        this.pyodide.globals.delete('_pytml_sec_name');
        this.pyodide.globals.delete('_pytml_sec_url');
        this.pyodide.globals.delete('_pytml_sec_tok');
      }
    }

    async registerSealedBridge(block) {
      if (!block.sealed) return;
      const source = await this.unsealBundle(block.sealed, block.sealedKey || '', block.sealedInline || '');
      this.pyodide.globals.set('_pytml_seal_name', block.secureName || 'remote');
      this.pyodide.globals.set('_pytml_seal_src', source);
      try {
        await this.pyodide.runPythonAsync('import pytml; pytml._register_sealed(_pytml_seal_name, _pytml_seal_src); None');
      } finally {
        this.pyodide.globals.delete('_pytml_seal_name');
        this.pyodide.globals.delete('_pytml_seal_src');
      }
    }

    async fetchVfsEntries(specInput) {
      const specs = parseFileSpecs(specInput);
      const entries = [];
      for (const { target, url } of specs) {
        const resolved = new URL(url, document.baseURI);
        if (location.protocol === 'file:' && resolved.protocol === 'file:') {
          throw new Error(`Pytml cannot fetch mounted file ("${url}") from file://. Serve over HTTP(S).`);
        }
        const resp = await fetch(resolved.href, {
          credentials: IS_FILE_PROTOCOL ? 'omit' : 'same-origin',
          mode: 'cors'
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status} while mounting file ${resolved.href}`);
        const bytes = new Uint8Array(await resp.arrayBuffer());
        entries.push({ path: target, bytes });
      }
      return entries;
    }

    writeVfsEntries(fsObj, entries) {
      const mounted = [];
      if (!fsObj || typeof fsObj.writeFile !== 'function') return mounted;
      for (const { path, bytes } of entries) {
        const raw = String(path || '').replace(/\\/g, '/').replace(/^\/+/, '');
        if (!raw || raw.includes('\0')) continue;
        const segments = raw.split('/').filter((s) => s && s !== '.');
        if (!segments.length || segments.some((s) => s === '..')) continue;
        const rel = segments.join('/');
        const slashIdx = rel.lastIndexOf('/');
        if (slashIdx > 0 && typeof fsObj.mkdirTree === 'function') {
          try { fsObj.mkdirTree(rel.slice(0, slashIdx)); } catch (_) {}
        }
        fsObj.writeFile(rel, bytes);
        if (this._mountedFiles) this._mountedFiles.add(rel);
        mounted.push(rel);
      }
      return mounted;
    }

    async mountFiles(specInput) {
      let raw = specInput;
      if (typeof raw === 'string' && (raw.trim().startsWith('{') || raw.trim().startsWith('['))) {
        try { raw = JSON.parse(raw); } catch (_) {}
      }
      const entries = await this.fetchVfsEntries(raw);
      if (!entries.length) return '[]';
      const mounted = this.writeVfsEntries(this.pyodide?.FS, entries);
      if (mounted.length) {
        await this.pyodide.runPythonAsync("import importlib, sys\nfor _p in ('', '.', '/'):\n    if _p not in sys.path: sys.path.insert(0, _p)\nimportlib.invalidate_caches()");
      }
      return JSON.stringify(mounted);
    }

    async installPackages(pkgInput) {
      let raw = pkgInput;
      if (typeof raw === 'string' && raw.trim().startsWith('[')) {
        try { raw = JSON.parse(raw); } catch (_) {}
      }
      const needed = parsePackageList(raw).filter((p) => !this._installedPackages.has(p));
      if (!needed.length) return [];
      if (this.runtime === 'micropython') {
        throw new Error(`Packages (${needed.join(', ')}) require full Pyodide runtime; remove fast/data-runtime="micropython" or use runtime="pyodide".`);
      }
      let micropipLoaded = false;
      for (const pkg of needed) {
        try {
          await this.pyodide.loadPackage(pkg);
          this._installedPackages.add(pkg);
        } catch (_) {
          if (!micropipLoaded) {
            await this.pyodide.loadPackage('micropip');
            micropipLoaded = true;
          }
          await this.pyodide.runPythonAsync(`import micropip; await micropip.install(${JSON.stringify(pkg)})`);
          this._installedPackages.add(pkg);
        }
      }
      return needed;
    }

    async read_input_file(el, binary = false) {
      const file = el && el.files && el.files[0];
      if (!file) return null;
      const base = { name: file.name || 'file', size: Number(file.size || 0), type: file.type || '' };
      if (binary) {
        const buf = await file.arrayBuffer();
        base.bytes = new Uint8Array(buf);
      } else {
        base.text = await file.text();
      }
      return base;
    }

    applyWorkerUI(msg) {
      if (!msg) return;
      const op = String(msg.op || '');
      if (op === 'download') {
        this.download(msg.content ?? '', msg.filename || 'export.txt', msg.mime || 'text/plain;charset=utf-8');
        return;
      }
      if (op === 'say') {
        const val = msg.value == null ? '' : String(msg.value);
        if (msg.target) this.element(msg.target).text = val;
        else this.addOutput(val, false);
        return;
      }
      if (!msg.target) return;
      const proxy = this.element(msg.target);
      if (op === 'text') proxy.text = msg.value ?? '';
      else if (op === 'html') proxy.html = msg.value ?? '';
      else if (op === 'value') proxy.value = msg.value ?? '';
      else if (op === 'show') proxy.visible = true;
      else if (op === 'hide') proxy.visible = false;
      else if (op === 'css' && msg.styles && typeof msg.styles === 'object') {
        for (const [k, v] of Object.entries(msg.styles)) {
          if (k.includes('-')) proxy.element.style.setProperty(k, String(v));
          else proxy.element.style[k] = String(v);
        }
      }
    }

    createWorkerBridge(source, packages = [], vfsFiles = [], bridgeName = '') {
      const rawIndex = IS_FILE_PROTOCOL ? PYODIDE_INDEX : (this.options.pyodideIndexURL || PYODIDE_INDEX);
      let indexURL = rawIndex.endsWith('/') ? rawIndex : `${rawIndex}/`;
      if (!IS_FILE_PROTOCOL && typeof document !== 'undefined' && !/^[a-z]+:/i.test(indexURL)) {
        try { indexURL = new URL(indexURL, document.baseURI).href; } catch (_) {}
      }
      const moduleURL = `${indexURL}pyodide.mjs`;
      const scriptURL = `${indexURL}pyodide.js`;
      const factory = this.options.workerFactory || CONFIG.workerFactory;
      if (!factory && typeof global.Worker !== 'function') {
        return null;
      }
      const sabWanted = this.options.sharedMemory !== false && CONFIG.sharedMemory !== false;
      const sabSupported = sabWanted && typeof global.SharedArrayBuffer === 'function' && global.crossOriginIsolated === true;
      const sab = sabSupported ? new global.SharedArrayBuffer(65536) : null;

      const workerCode = [
        "'use strict';",
        'let pyodide = null;',
        'let _sabCtrl = null;',
        'let _sabBytes = null;',
        'let _mainReqId = 1;',
        'const _mainPending = new Map();',
        'function _requestMain(msg) {',
        '  return new Promise((resolve, reject) => {',
        '    const reqId = _mainReqId++;',
        '    _mainPending.set(reqId, { resolve, reject });',
        '    self.postMessage(Object.assign({ type: "rpc_main", reqId }, msg));',
        '  });',
        '}',
        'function _syncReadMain(target, prop) {',
        '  if (!_sabCtrl || !_sabBytes) throw new Error("Synchronous worker DOM reads require crossOriginIsolated (SharedArrayBuffer); use await ui.get(...) instead.");',
        '  Atomics.store(_sabCtrl, 0, 0);',
        '  self.postMessage({ type: "sab_req", target: String(target), prop: String(prop || "value") });',
        '  const status = Atomics.wait(_sabCtrl, 0, 0, 2000);',
        '  if (status === "timed-out") throw new Error("Timed out waiting for main-thread shared memory read");',
        '  const state = Atomics.load(_sabCtrl, 0);',
        '  const len = Atomics.load(_sabCtrl, 1);',
        '  const text = new TextDecoder().decode(_sabBytes.slice(0, len));',
        '  const parsed = JSON.parse(text || "null");',
        '  if (state < 0) throw new Error(String(parsed || "Shared memory read failed"));',
        '  return parsed;',
        '}',
        'async function initWorker(cfg) {',
        '  if (cfg.sab) {',
        '    _sabCtrl = new Int32Array(cfg.sab, 0, 2);',
        '    _sabBytes = new Uint8Array(cfg.sab, 8);',
        '  }',
        '  let loadFn = globalThis.loadPyodide;',
        '  if (typeof loadFn !== "function") {',
        '    if (cfg.moduleURL) {',
        '      try {',
        '        const mod = await import(cfg.moduleURL);',
        '        loadFn = mod.loadPyodide || (mod.default && mod.default.loadPyodide) || globalThis.loadPyodide;',
        '      } catch (esmErr) {',
        '        if (typeof globalThis.importScripts === "function" && cfg.scriptURL) {',
        '          globalThis.importScripts(cfg.scriptURL);',
        '          loadFn = globalThis.loadPyodide;',
        '        } else {',
        '          throw esmErr;',
        '        }',
        '      }',
        '    } else if (typeof globalThis.importScripts === "function" && cfg.scriptURL) {',
        '      globalThis.importScripts(cfg.scriptURL);',
        '      loadFn = globalThis.loadPyodide;',
        '    }',
        '  }',
        '  if (typeof loadFn !== "function") throw new Error("Failed to load loadPyodide in Web Worker");',
        '  pyodide = await loadFn({ indexURL: cfg.indexURL });',
        '  if (cfg.vfsFiles && cfg.vfsFiles.length && pyodide.FS) {',
        '    for (const f of cfg.vfsFiles) {',
        '      const rel = String(f.path || "").replace(/^\\/+/, "");',
        '      if (!rel) continue;',
        '      const idx = rel.lastIndexOf("/");',
        '      if (idx > 0 && pyodide.FS.mkdirTree) { try { pyodide.FS.mkdirTree(rel.slice(0, idx)); } catch (_) {} }',
        '      pyodide.FS.writeFile(rel, f.bytes instanceof Uint8Array ? f.bytes : new Uint8Array(f.bytes));',
        '    }',
        '    await pyodide.runPythonAsync("import sys\\nfor _p in (\'\', \'.\', \'/\'):\\n    if _p not in sys.path: sys.path.insert(0, _p)");',
        '  }',
        '  if (cfg.packages && cfg.packages.length) {',
        '    let mp = false;',
        '    for (const pkg of cfg.packages) {',
        '      try { await pyodide.loadPackage(pkg); } catch (_) {',
        '        if (!mp) { await pyodide.loadPackage("micropip"); mp = true; }',
        '        await pyodide.runPythonAsync("import micropip; await micropip.install(" + JSON.stringify(pkg) + ")");',
        '      }',
        '    }',
        '  }',
        '  self._pytmlPostUI = (op, target, valJson) => {',
        '    const extra = valJson ? JSON.parse(valJson) : {};',
        '    self.postMessage(Object.assign({ type: "ui", op, target }, extra));',
        '  };',
        '  self._pytmlPostEvent = (event, dataJson) => {',
        '    self.postMessage({ type: "event", event, dataJson });',
        '  };',
        '  self._pytmlGetUI = (target, prop) => _requestMain({ op: "get", target, prop });',
        '  self._pytmlSyncUI = (target, prop) => _syncReadMain(target, prop);',
        '  pyodide.globals.set("_w_src", cfg.source);',
        '  await pyodide.runPythonAsync(',
        '    "import json, inspect, textwrap, js\\n" +',
        '    "class _WorkerUI:\\n" +',
        '    "    def text(self, target, value): js._pytmlPostUI(\'text\', str(target), json.dumps({\'value\': \'\' if value is None else str(value)}))\\n" +',
        '    "    def html(self, target, value): js._pytmlPostUI(\'html\', str(target), json.dumps({\'value\': \'\' if value is None else str(value)}))\\n" +',
        '    "    def value(self, target, value): js._pytmlPostUI(\'value\', str(target), json.dumps({\'value\': \'\' if value is None else str(value)}))\\n" +',
        '    "    def css(self, target, styles, value=None):\\n" +',
        '    "        s = styles if isinstance(styles, dict) else {str(styles): str(value)}\\n" +',
        '    "        js._pytmlPostUI(\'css\', str(target), json.dumps({\'styles\': s}))\\n" +',
        '    "    def show(self, target): js._pytmlPostUI(\'show\', str(target), \'{}\')\\n" +',
        '    "    def hide(self, target): js._pytmlPostUI(\'hide\', str(target), \'{}\')\\n" +',
        '    "    async def get(self, target, prop=\'value\'): return await js._pytmlGetUI(str(target), str(prop))\\n" +',
        '    "    def sync_get(self, target, prop=\'value\'): return js._pytmlSyncUI(str(target), str(prop))\\n" +',
        '    "ui = _WorkerUI()\\n" +',
        '    "def _w_say(*args, to=None, sep=\' \'): js._pytmlPostUI(\'say\', str(to) if to else \'\', json.dumps({\'value\': sep.join(str(a) for a in args)}))\\n" +',
        '    "def _w_emit(event, data=None): js._pytmlPostEvent(str(event), json.dumps(data))\\n" +',
        '    "def _w_progress(value, label=None): _w_emit(\'progress\', {\'value\': value, \'label\': label})\\n" +',
        '    "def _w_download(filename, content, mime=\'text/plain;charset=utf-8\'): js._pytmlPostUI(\'download\', \'\', json.dumps({\'filename\': str(filename), \'content\': str(content), \'mime\': str(mime)}))\\n" +',
        '    "_w_ns = {\'__name__\': \'__pytml_worker__\', \'ui\': ui, \'say\': _w_say, \'emit\': _w_emit, \'progress\': _w_progress, \'download\': _w_download}\\n" +',
        '    "exec(compile(textwrap.dedent(_w_src), \'<worker>\', \'exec\'), _w_ns, _w_ns)\\n" +',
        '    "async def _w_invoke(act, pjson, method):\\n" +',
        '    "    data = json.loads(pjson) if pjson else None\\n" +',
        '    "    def _call(fn, d):\\n" +',
        '    "        if isinstance(d, dict) and \'__posargs__\' in d: return fn(*d[\'__posargs__\'], **(d.get(\'__kw__\') or {}))\\n" +',
        '    "        if isinstance(d, dict): return fn(**d)\\n" +',
        '    "        return fn() if d is None else fn(d)\\n" +',
        '    "    if act:\\n" +',
        '    "        fn = _w_ns.get(act)\\n" +',
        '    "        if callable(fn):\\n" +',
        '    "            r = _call(fn, data)\\n" +',
        '    "            return json.dumps(await r if inspect.isawaitable(r) else r)\\n" +',
        '    "        h = _w_ns.get(\'handle\')\\n" +',
        '    "        if callable(h):\\n" +',
        '    "            r = h(act, data)\\n" +',
        '    "            return json.dumps(await r if inspect.isawaitable(r) else r)\\n" +',
        '    "        raise RuntimeError(\'Unknown worker action: \' + str(act))\\n" +',
        '    "    fn = _w_ns.get(\'on_receive\' if method == \'GET\' else \'on_send\') or _w_ns.get(\'status\' if method == \'GET\' else \'handle\')\\n" +',
        '    "    if not callable(fn): raise RuntimeError(\'Worker must define public functions, on_send, on_receive, or handle\')\\n" +',
        '    "    r = fn(\'default\', data) if fn is _w_ns.get(\'handle\') else _call(fn, data)\\n" +',
        '    "    return json.dumps(await r if inspect.isawaitable(r) else r)\\n"',
        '  );',
        '  pyodide.globals.delete("_w_src");',
        '}',
        'let bootPromise = null;',
        'self.onmessage = async (ev) => {',
        '  const msg = ev.data || {};',
        '  if (msg.type === "rpc_main_reply") {',
        '    const w = _mainPending.get(msg.reqId);',
        '    if (w) { _mainPending.delete(msg.reqId); if (msg.ok) w.resolve(msg.value); else w.reject(new Error(msg.error || "Main RPC error")); }',
        '    return;',
        '  }',
        '  if (msg.type === "init") {',
        '    try {',
        '      bootPromise = initWorker(msg);',
        '      await bootPromise;',
        '      self.postMessage({ id: msg.id, ok: true });',
        '    } catch (e) {',
        '      self.postMessage({ id: msg.id, ok: false, error: e?.message || String(e) });',
        '    }',
        '    return;',
        '  }',
        '  try {',
        '    if (bootPromise) await bootPromise;',
        '    pyodide.globals.set("_w_act", String(msg.action || ""));',
        '    pyodide.globals.set("_w_json", msg.payloadJson == null ? "null" : String(msg.payloadJson));',
        '    pyodide.globals.set("_w_m", String(msg.method || "POST"));',
        '    const out = await pyodide.runPythonAsync("await _w_invoke(_w_act, _w_json, _w_m)");',
        '    self.postMessage({ id: msg.id, ok: true, result: out });',
        '  } catch (e) {',
        '    self.postMessage({ id: msg.id, ok: false, error: e?.message || String(e) });',
        '  }',
        '};'
      ].join('\n');

      let worker;
      let blobUrl = '';
      if (factory) {
        worker = factory(workerCode, { indexURL, scriptURL, moduleURL, packages, vfsFiles, sab, bridgeName });
      } else {
        const blob = new Blob([workerCode], { type: 'application/javascript' });
        blobUrl = URL.createObjectURL(blob);
        try {
          worker = new global.Worker(blobUrl, { type: 'module' });
        } catch (_) {
          worker = new global.Worker(blobUrl);
        }
      }
      this._workers.push(worker);
      let nextId = 1;
      const pending = new Map();
      const sabCtrl = sab ? new Int32Array(sab, 0, 2) : null;
      const sabBytes = sab ? new Uint8Array(sab, 8) : null;

      worker.onmessage = (ev) => {
        const msg = ev.data || {};
        if (msg.type === 'ui') {
          try { this.applyWorkerUI(msg); } catch (err) { this.addError(`Worker UI error: ${err.message}`); }
          return;
        }
        if (msg.type === 'event') {
          const evName = String(msg.event || '');
          const dataJson = msg.dataJson == null ? 'null' : String(msg.dataJson);
          if (this.pyodide && bridgeName) {
            try {
              this.pyodide.globals.set('_pytml_wk_ev_b', bridgeName);
              this.pyodide.globals.set('_pytml_wk_ev_n', evName);
              this.pyodide.globals.set('_pytml_wk_ev_d', dataJson);
              this.pyodide.runPython('import pytml; pytml._dispatch_worker_event(_pytml_wk_ev_b, _pytml_wk_ev_n, _pytml_wk_ev_d)');
              this.pyodide.globals.delete('_pytml_wk_ev_b');
              this.pyodide.globals.delete('_pytml_wk_ev_n');
              this.pyodide.globals.delete('_pytml_wk_ev_d');
            } catch (_) {}
          }
          if (typeof document !== 'undefined') {
            let parsed = null;
            try { parsed = JSON.parse(dataJson); } catch (_) { parsed = dataJson; }
            try { document.dispatchEvent(new CustomEvent('pytml:worker-event', { detail: { worker: bridgeName, event: evName, data: parsed } })); } catch (_) {}
          }
          return;
        }
        if (msg.type === 'rpc_main') {
          try {
            const val = this.element(msg.target)[msg.prop || 'value'];
            worker.postMessage({ type: 'rpc_main_reply', reqId: msg.reqId, ok: true, value: val });
          } catch (err) {
            worker.postMessage({ type: 'rpc_main_reply', reqId: msg.reqId, ok: false, error: err?.message || String(err) });
          }
          return;
        }
        if (msg.type === 'sab_req' && sabCtrl && sabBytes) {
          let state = 1;
          let payload;
          try {
            payload = this.element(msg.target)[msg.prop || 'value'];
          } catch (err) {
            state = -1;
            payload = err?.message || String(err);
          }
          const encoded = _utf8Encode(JSON.stringify(payload === undefined ? null : payload));
          const len = Math.min(encoded.length, sabBytes.length);
          sabBytes.set(encoded.subarray(0, len), 0);
          Atomics.store(sabCtrl, 1, len);
          Atomics.store(sabCtrl, 0, state);
          Atomics.notify(sabCtrl, 0, 1);
          return;
        }
        const { id, ok, result, error } = msg;
        const wait = pending.get(id);
        if (!wait) return;
        pending.delete(id);
        if (ok) wait.resolve(result);
        else wait.reject(new Error(error || 'Worker execution failed'));
      };
      worker.onerror = (ev) => {
        const err = new Error(ev?.message || 'Web Worker error');
        for (const w of pending.values()) w.reject(err);
        pending.clear();
      };
      const sendMsg = (msg) => new Promise((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve, reject });
        worker.postMessage({ id, ...msg });
      });
      const initReady = sendMsg({ type: 'init', scriptURL, moduleURL, indexURL, source, packages, vfsFiles, sab }).finally(() => {
        if (blobUrl) URL.revokeObjectURL(blobUrl);
      });
      return {
        mode: 'worker',
        sharedMemory: !!sab,
        async invoke(action, payloadJson, method) {
          await initReady;
          return await sendMsg({ type: 'call', action, payloadJson, method });
        },
        terminate() {
          for (const w of pending.values()) w.reject(new Error('Worker terminated'));
          pending.clear();
          try { worker.terminate?.(); } catch (_) {}
        }
      };
    }

    async registerWorkerBridge(block) {
      let source = block.code || '';
      if (block.src) {
        const resolved = new URL(block.src, document.baseURI);
        const resp = await fetch(resolved.href, {
          credentials: IS_FILE_PROTOCOL ? 'omit' : 'same-origin',
          mode: 'cors'
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status} while loading worker ${resolved.href}`);
        source = await resp.text();
      }
      const pkgs = parsePackageList(block.packages);
      const vfsFiles = block.files && block.files.length ? await this.fetchVfsEntries(block.files) : [];
      const bridgeName = block.secureName || (block.element?.id && /^[A-Za-z_]\w*$/.test(block.element.id) ? block.element.id : block.id);
      const handle = this.createWorkerBridge(source, pkgs, vfsFiles, bridgeName);
      if (!handle) {
        if (vfsFiles.length) {
          this.writeVfsEntries(this.pyodide?.FS, vfsFiles);
          await this.pyodide.runPythonAsync("import importlib, sys\nfor _p in ('', '.', '/'):\n    if _p not in sys.path: sys.path.insert(0, _p)\nimportlib.invalidate_caches()");
        }
        if (pkgs.length) await this.installPackages(pkgs);
        this.pyodide.globals.set('_pytml_seal_name', bridgeName);
        this.pyodide.globals.set('_pytml_seal_src', source);
        try {
          await this.pyodide.runPythonAsync('import pytml; pytml._register_sealed(_pytml_seal_name, _pytml_seal_src, True); None');
        } finally {
          this.pyodide.globals.delete('_pytml_seal_name');
          this.pyodide.globals.delete('_pytml_seal_src');
        }
        return;
      }
      this.pyodide.globals.set('_pytml_wk_name', bridgeName);
      this.pyodide.globals.set('_pytml_wk_h', handle);
      try {
        await this.pyodide.runPythonAsync('import pytml; pytml._register_worker(_pytml_wk_name, _pytml_wk_h); None');
      } finally {
        this.pyodide.globals.delete('_pytml_wk_name');
        this.pyodide.globals.delete('_pytml_wk_h');
      }
    }

    async runAllPythonScripts() {
      for (const block of this.findPythonBlocks()) {
        if (block.files && block.files.length && !block.worker) {
          await this.mountFiles(block.files);
        }
        if (block.packages && block.packages.length && !block.worker) {
          await this.installPackages(block.packages);
        }
        if (block.worker) {
          await this.registerWorkerBridge(block);
          this.programs.set(block.id, (this.programs.get(block.id) || 0) + 1);
          block.element.setAttribute('data-pytml-hidden', '');
          continue;
        }
        if (block.secure) {
          await this.registerSecureBridge(block);
        }
        if (block.sealed) {
          await this.registerSealedBridge(block);
        }
        if (block.src && !block.secure && !block.sealed) {
          const resolved = new URL(block.src, document.baseURI);
          if (location.protocol === 'file:' && resolved.protocol === 'file:') {
            throw new Error(`Pytml cannot read a separate local Python file ("${block.src}") from file:// because browsers block local-file fetches. Use inline <py> / <pyN> code or an HTTPS src.`);
          }
          const response = await fetch(resolved.href, {
            credentials: IS_FILE_PROTOCOL ? 'omit' : 'same-origin',
            mode: 'cors'
          });
          if (!response.ok) throw new Error(`HTTP ${response.status} while loading ${resolved.href}`);
          await this.executePythonCode(await response.text(), block.id, block.isolated);
        } else if (block.code.trim() && !block.sealed) {
          await this.executePythonCode(block.code, block.id, block.isolated);
        } else if (block.secure || block.sealed) {
          this.programs.set(block.id, (this.programs.get(block.id) || 0) + 1);
        }
        block.element.setAttribute('data-pytml-hidden', '');
      }
    }

    async prepare_python_globals() {
      await this.pyodide.runPythonAsync('from pytml import _bind_all_dom; _bind_all_dom(globals())');
    }

    async executePythonCode(source, programId = 'py', isolated = false) {
      if (!this.ready) throw new Error('Pytml is not ready yet.');
      if (this.runtime === 'micropython') {
        const cleaned = transformMicroPythonInputCalls(dedentSource(source));
        try {
          if (isolated) {
            this.pyodide.globals.set('_pytml_source', cleaned);
            await this.pyodide.runPythonAsync("import pytml\n_ns = {}\npytml._bind_all_dom(_ns)\nexec(compile(_pytml_source, '<pytml>', 'exec'), _ns, _ns)");
            this.pyodide.globals.delete('_pytml_source');
          } else {
            await this.prepare_python_globals();
            await this.pyodide.runPythonAsync(cleaned);
          }
          this.programs.set(programId, (this.programs.get(programId) || 0) + 1);
          return true;
        } catch (error) {
          const message = error?.message || String(error);
          this.addError(`Execution error in ${programId}: ${message}`);
          return false;
        }
      }
      if (this.options.loadPackagesFromImports) {
        try { await this.pyodide.loadPackagesFromImports(source); } catch (_) {}
      }
      this.pyodide.globals.set('_pytml_source', source);
      this.pyodide.globals.set('_pytml_isolated', !!isolated);
      try {
        await this.pyodide.runPythonAsync('await _pytml_run_source(_pytml_source, _pytml_isolated)');
        this.programs.set(programId, (this.programs.get(programId) || 0) + 1);
      } catch (error) {
        const message = error?.message || String(error);
        this.addError(`Execution error in ${programId}: ${message}`);
        return false;
      } finally {
        this.pyodide.globals.delete('_pytml_source');
        this.pyodide.globals.delete('_pytml_isolated');
      }
    }

    async http_request(url, method = 'GET', body = null, headersJson = '{}', credentials = 'same-origin') {
      let headers = {};
      try { headers = JSON.parse(headersJson || '{}'); } catch (_) {}
      const opts = { method, headers, credentials };
      if (body !== null && body !== undefined && method !== 'GET' && method !== 'HEAD') {
        opts.body = String(body);
      }
      const res = await fetch(String(url), opts);
      const text = await res.text();
      return { ok: res.ok, status: res.status, statusText: res.statusText || '', text };
    }

    element(target) {
      let el = target;
      if (typeof target === 'string') {
        const looksLikeSelector = target.startsWith('#') || target.startsWith('.') || target.includes('[') || target.includes(' ') || target.includes(':');
        el = looksLikeSelector ? document.querySelector(target) : document.getElementById(target);
      }
      if (!el) throw new Error(`Pytml element not found: ${target}`);
      return this.makeElementProxy(el);
    }

    makeElementProxy(el) {
      return {
        element: el,
        get value() { return el.value ?? ''; },
        set value(v) { el.value = v == null ? '' : String(v); },
        get text() { return el.textContent ?? ''; },
        set text(v) { el.textContent = v == null ? '' : String(v); },
        get html() { return el.innerHTML ?? ''; },
        set html(v) { el.innerHTML = v == null ? '' : String(v); },
        get checked() { return !!el.checked; },
        set checked(v) { el.checked = !!v; },
        get selected() { return !!el.selected; },
        set selected(v) { el.selected = !!v; },
        get disabled() { return !!el.disabled; },
        set disabled(v) { el.disabled = !!v; },
        get visible() { return getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden'; },
        set visible(v) { el.style.display = v ? '' : 'none'; },
        get_style: (name) => getComputedStyle(el)[String(name)],
        set_style: (name, value) => { el.style[String(name)] = String(value); },
        clear: () => { while (el.firstChild) el.removeChild(el.firstChild); if ('value' in el) el.value = ''; },
        scroll_to: (x, y, behavior='auto') => el.scrollTo({ left: Number(x)||0, top: Number(y)||0, behavior }),
        emit: (name, detail={}) => el.dispatchEvent(new CustomEvent(String(name), { detail, bubbles:true })),
        get files() { return [...(el.files || [])].map(f => ({name:f.name,size:f.size,type:f.type,last_modified:f.lastModified})); }
      };
    }

    api_event(event) { return normalizeEvent(event); }
    api_event_json(event) { return JSON.stringify(normalizeEvent(event)); }
    clear_element(el) { while (el.firstChild) el.removeChild(el.firstChild); if ('value' in el) el.value = ''; }
    scroll_element(el, x=0, y=0, behavior='auto') { el.scrollTo({ left:Number(x)||0, top:Number(y)||0, behavior }); }
    get_style(el, name) { return getComputedStyle(el)[name]; }
    emit(el, name, detail={}) { el.dispatchEvent(new CustomEvent(name, { detail, bubbles:true })); }
    sleep(ms) { return new Promise(resolve => setTimeout(resolve, Number(ms)||0)); }

    bindPythonCallback(el, event, callback, options=undefined) {
      if (!this._callbackRegistry.has(el)) this._callbackRegistry.set(el, new Map());
      const eventMap = this._callbackRegistry.get(el);
      if (!eventMap.has(event)) eventMap.set(event, []);
      const proxy = this.pyodide.ffi.create_proxy((raw) => {
        try { return callback(normalizeEvent(raw)); }
        catch (error) { this.addError(`Event handler error: ${error.message}`); }
      });
      el.addEventListener(event, proxy, options);
      eventMap.get(event).push({ callback, proxy });
      return () => {
        el.removeEventListener(event, proxy, options);
        try { proxy.destroy(); } catch (_) {}
      };
    }

    async getUserInput(prompt) {
      return new Promise((resolve) => {
        if (!this.outputContainer) this.createOutputContainer();
        const box = document.createElement('div');
        box.className = 'pytml-input-container';
        const label = document.createElement('div'); label.className = 'pytml-input-prompt'; label.textContent = prompt || 'Enter value:';
        const input = document.createElement('input'); input.className = 'pytml-input-field'; input.type = 'text'; input.autocomplete = 'off';
        const submit = document.createElement('button'); submit.className = 'pytml-input-submit'; submit.type = 'button'; submit.textContent = 'Submit';
        box.append(label, input, submit); this.outputContainer.appendChild(box);
        let done = false;
        const finish = () => { if (done) return; done = true; const value=input.value; box.remove(); resolve(value); };
        submit.addEventListener('click', finish); input.addEventListener('keydown', e => { if (e.key === 'Enter') finish(); });
        input.focus(); box.scrollIntoView?.({behavior:'smooth',block:'center'});
      });
    }

    addOutput(text, isError=false) {
      if (!this.outputContainer) this.createOutputContainer();
      const line = document.createElement('div');
      line.className = `pytml-line${isError ? ' pytml-error' : ''}`;
      line.textContent = String(text);
      this.outputContainer.appendChild(line);
      this.outputContainer.scrollTop = this.outputContainer.scrollHeight;
    }

    addError(text) {
      this.addOutput(`X ${text}`, true);
      if (typeof document !== 'undefined') {
        try { document.dispatchEvent(new CustomEvent('pytml:error', { detail: { message: String(text) } })); } catch (_) {}
      }
      if (this.pyodide && !this._inErrorDispatch) {
        this._inErrorDispatch = true;
        try {
          this.pyodide.globals.set('_pytml_err_msg', String(text));
          this.pyodide.runPython('import pytml; pytml._dispatch_python_error(_pytml_err_msg)');
          this.pyodide.globals.delete('_pytml_err_msg');
        } catch (_) {}
        finally { this._inErrorDispatch = false; }
      }
    }

    showStatus(message, isError=false) {
      if (!this.statusElement) { this.statusElement=document.createElement('div'); document.body.appendChild(this.statusElement); }
      this.statusElement.className = `pytml-status${isError ? ' error' : ''}`;
      this.statusElement.textContent = String(message);
      this.statusElement.style.display = 'block';
    }
    hideStatus() { if (this.statusElement) { this.statusElement.remove(); this.statusElement=null; } }

    setTimeout(fn, ms) {
      const id = window.setTimeout(() => {
        try { fn(); } catch (e) { this.addError(`Timer error: ${e.message}`); }
      }, Number(ms)||0);
      this._timeouts.set(id, fn);
      return id;
    }

    setInterval(fn, ms) {
      const id = window.setInterval(() => {
        try { fn(); } catch (e) { this.addError(`Timer error: ${e.message}`); }
      }, Number(ms)||0);
      this._intervals.set(id, fn);
      return id;
    }
    clearTimeout(id) {
      window.clearTimeout(id);
      const fn = this._timeouts.get(id);
      if (fn) {
        try { fn.destroy(); } catch (_) {}
        this._timeouts.delete(id);
      }
    }

    clearInterval(id) {
      window.clearInterval(id);
      const fn = this._intervals.get(id);
      if (fn) {
        try { fn.destroy(); } catch (_) {}
        this._intervals.delete(id);
      }
    }
    clipboard_write(text) {
      if (!navigator.clipboard?.writeText) return Promise.reject(new Error('Clipboard API unavailable'));
      return navigator.clipboard.writeText(String(text));
    }
    clipboard_read() {
      if (!navigator.clipboard?.readText) return Promise.reject(new Error('Clipboard API unavailable'));
      return navigator.clipboard.readText();
    }
    alert(message) { return window.alert(String(message)); }
    confirm(message) { return window.confirm(String(message)); }
    storage_get(key, fallback=null) { return localStorage.getItem(String(key)) ?? fallback; }
    storage_set(key, value) { localStorage.setItem(String(key), String(value)); }
    storage_remove(key) { localStorage.removeItem(String(key)); }
    download(data, filename, mime='text/plain;charset=utf-8') {
      const blob = data instanceof Blob ? data : new Blob([String(data)], { type: mime });
      const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href=url; a.download=String(filename); a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    makeJoystick(target) {
      const el = this.element(target).element;
      if (el.__pytmlJoystick) return this.makeJoystickProxy(el);
      el.classList.add('pytml-joystick'); el.style.touchAction='none';
      const state={x:0,y:0,magnitude:0,angle:0,active:false}; this._joystickState.set(el,state);
      const knob=document.createElement('div'); knob.className='pytml-joystick-knob'; el.appendChild(knob);
      const move=(ev)=>{
        const r=el.getBoundingClientRect(), cx=r.left+r.width/2, cy=r.top+r.height/2, max=Math.max(1,Math.min(r.width,r.height)/2);
        const dx=ev.clientX-cx, dy=ev.clientY-cy, angle=Math.atan2(dy,dx), magnitude=Math.min(1,Math.hypot(dx,dy)/max);
        state.x=Math.cos(angle)*magnitude; state.y=Math.sin(angle)*magnitude; state.magnitude=magnitude; state.angle=angle; state.active=true;
        knob.style.left=`${50+state.x*35}%`; knob.style.top=`${50+state.y*35}%`;
        el.dispatchEvent(new CustomEvent('joystickmove',{detail:{...state},bubbles:true}));
      };
      const reset=(ev)=>{ state.x=state.y=state.magnitude=state.angle=0; state.active=false; knob.style.left='50%'; knob.style.top='50%'; el.dispatchEvent(new CustomEvent('joystickmove',{detail:{...state},bubbles:true})); try{el.releasePointerCapture?.(ev.pointerId)}catch(_){} };
      el.addEventListener('pointerdown',ev=>{el.setPointerCapture?.(ev.pointerId);move(ev)});
      el.addEventListener('pointermove',ev=>{if(el.hasPointerCapture?.(ev.pointerId))move(ev)});
      el.addEventListener('pointerup',reset); el.addEventListener('pointercancel',reset); el.__pytmlJoystick=true;
      return this.makeJoystickProxy(el);
    }
    makeJoystickProxy(el) {
      const base=this.makeElementProxy(el);
      Object.defineProperties(base, {
        joystick_x:{enumerable:true,get:()=>this._joystickState.get(el)?.x||0},
        joystick_y:{enumerable:true,get:()=>this._joystickState.get(el)?.y||0},
        magnitude:{enumerable:true,get:()=>this._joystickState.get(el)?.magnitude||0},
        angle:{enumerable:true,get:()=>this._joystickState.get(el)?.angle||0},
        active:{enumerable:true,get:()=>this._joystickState.get(el)?.active||false}
      });
      return base;
    }
    joystick_state(el) { return this._joystickState.get(el) || {x:0,y:0,magnitude:0,angle:0,active:false}; }
    // --- Game Kit helpers (used by the lazily loaded Python game module) ---
    load_image(url, cors = false) {
      return new Promise((resolve, reject) => {
        const img = new Image();
        // Drawing never needs CORS. Setting crossOrigin would make images fail on file:// and on
        // servers without CORS headers, so it is opt-in (only needed to read pixels back).
        if (cors) img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error(`Could not load image: ${url}`));
        img.src = String(url);
      });
    }
    gamepad_snapshot(index = 0) {
      const g = (navigator.getGamepads?.() || [])[Number(index)];
      if (!g || !g.connected) return undefined; // undefined -> None in Python (null would arrive as jsnull)
      return { id: g.id, index: g.index, mapping: g.mapping, buttons: [...g.buttons].map(b => b.value), axes: [...g.axes] };
    }
    gamepad_rumble(index = 0, ms = 200, strong = 1, weak = 1) {
      const g = (navigator.getGamepads?.() || [])[Number(index)];
      const actuator = g && g.vibrationActuator;
      if (!actuator || !actuator.playEffect) return false;
      actuator.playEffect('dual-rumble', { duration: Number(ms) || 0, strongMagnitude: Number(strong), weakMagnitude: Number(weak) }).catch?.(() => {});
      return true;
    }
    vibrate(pattern) { return !!(navigator.vibrate && navigator.vibrate(pattern)); }
    exit_fullscreen() { return document.fullscreenElement ? document.exitFullscreen() : Promise.resolve(); }

    makeTouchButton(target) {
      const el = this.element(target).element;
      if (el.__pytmlTouch) return this.makeElementProxy(el);
      el.classList.add('pytml-touch-button');
      const state = { down: false };
      this._touchState.set(el, state);
      const set = (value, ev) => {
        if (state.down === value) return;
        state.down = value;
        el.classList.toggle('pytml-down', value);
        el.dispatchEvent(new CustomEvent(value ? 'touchbuttondown' : 'touchbuttonup', { bubbles: true }));
        if (!value && ev) { try { el.releasePointerCapture?.(ev.pointerId); } catch (_) {} }
      };
      el.addEventListener('pointerdown', (ev) => { ev.preventDefault(); try { el.setPointerCapture?.(ev.pointerId); } catch (_) {} set(true, ev); });
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(type, (ev) => set(false, ev));
      el.addEventListener('contextmenu', (ev) => ev.preventDefault());
      el.__pytmlTouch = true;
      return this.makeElementProxy(el);
    }

    makeDPad(target) {
      const el = this.element(target).element;
      if (el.__pytmlTouch) return this.makeElementProxy(el);
      el.classList.add('pytml-dpad');
      const state = { left: false, right: false, up: false, down: false, x: 0, y: 0 };
      this._touchState.set(el, state);
      const arrows = {};
      for (const [dir, glyph, area] of [['up', '\u25B2', '1/2'], ['left', '\u25C0', '2/1'], ['right', '\u25B6', '2/3'], ['down', '\u25BC', '3/2']]) {
        const a = document.createElement('div');
        a.className = 'pytml-dpad-arrow'; a.textContent = glyph; a.style.gridArea = area;
        el.appendChild(a); arrows[dir] = a;
      }
      const apply = (next) => {
        let changed = false;
        for (const dir of ['left', 'right', 'up', 'down']) {
          if (state[dir] !== next[dir]) { state[dir] = next[dir]; arrows[dir].classList.toggle('pytml-down', next[dir]); changed = true; }
        }
        state.x = (state.right ? 1 : 0) - (state.left ? 1 : 0);
        state.y = (state.down ? 1 : 0) - (state.up ? 1 : 0);
        if (changed) el.dispatchEvent(new CustomEvent('dpadchange', { detail: { ...state }, bubbles: true }));
      };
      const read = (ev) => {
        const r = el.getBoundingClientRect();
        const nx = (ev.clientX - (r.left + r.width / 2)) / Math.max(1, r.width / 2);
        const ny = (ev.clientY - (r.top + r.height / 2)) / Math.max(1, r.height / 2);
        apply({ left: nx < -0.3, right: nx > 0.3, up: ny < -0.3, down: ny > 0.3 });
      };
      const release = (ev) => { apply({ left: false, right: false, up: false, down: false }); try { el.releasePointerCapture?.(ev.pointerId); } catch (_) {} };
      el.addEventListener('pointerdown', (ev) => { ev.preventDefault(); try { el.setPointerCapture?.(ev.pointerId); } catch (_) {} read(ev); });
      el.addEventListener('pointermove', (ev) => { if (el.hasPointerCapture?.(ev.pointerId)) read(ev); });
      for (const type of ['pointerup', 'pointercancel']) el.addEventListener(type, release);
      el.addEventListener('contextmenu', (ev) => ev.preventDefault());
      el.__pytmlTouch = true;
      return this.makeElementProxy(el);
    }

    // part: '' (button), 'left'|'right'|'up'|'down' (d-pad). Returns 0 or 1.
    touch_value(el, part = '') {
      const state = this._touchState.get(el);
      if (!state) return 0;
      return (part ? state[part] : state.down) ? 1 : 0;
    }
    gamepads() { return [...(navigator.getGamepads?.()||[])].filter(Boolean).map(g=>({id:g.id,index:g.index,connected:g.connected,buttons:[...g.buttons].map(b=>({pressed:b.pressed,value:b.value})),axes:[...g.axes]})); }
  }

  let singleton=null;
  function start(options={}) { if(!singleton) singleton=new Pytml(options); return singleton.start(); }
  async function boot() {
    if (typeof document === 'undefined') return;
    const run = async () => {
      if (!pageHasPythonBlocks()) {
        // Landing pages can warm the cache for the next page that uses Python.
        if (CONFIG.preload === true && CONFIG.cache !== false) {
          const idle = global.requestIdleCallback || ((fn) => setTimeout(fn, 1500));
          idle(() => PytmlCache.preload());
        }
        return;
      }
      try {
        await start();
      } catch (err) {
        console.error('[PYTML] boot failed:', err);
        failBootState(err?.message || 'Python failed to load. Refresh to retry.');
      }
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', run, { once: true });
    } else {
      run();
    }
  }

  installEarlyPythonHide();

  Pytml.cache = PytmlCache;
  Pytml.version = VERSION;
  Pytml.sharedMemorySupported = typeof global.SharedArrayBuffer === 'function' && global.crossOriginIsolated === true;
  Pytml.seal = async (source, options = {}) => JSON.stringify(await sealBundlePayload(source, options));
  Pytml.unseal = async (bundleOrJson, key = '') => {
    const obj = typeof bundleOrJson === 'string' ? JSON.parse(bundleOrJson) : bundleOrJson;
    return await unsealBundlePayload(obj, key);
  };
  global.Pytml=Pytml;
  global.PytmlStart=start;
  global.pytml=global.pytml||{start};
  boot();
})(typeof window!=='undefined'?window:globalThis);
