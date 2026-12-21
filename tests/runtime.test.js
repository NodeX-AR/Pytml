import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { minify } from '../tools/minify.mjs';

const src = await readFile('src/pytml-runtime.js', 'utf8');


test('Pytml is version 2.7.0 and pins Pyodide 314.0.7', () => {
  assert.match(src, /VERSION = '2\.7\.0'/);
  assert.match(src, /^version = '2\.7\.0'$/m);
  assert.match(src, /PYODIDE_VERSION = '314\.0\.7'/);
  assert.match(src, /cdn\.jsdelivr\.net\/pyodide\/v\$\{PYODIDE_VERSION\}\/full/);
});

test('Pyodide boot is deferred until the page contains Python blocks', () => {
  assert.match(src, /preconnect\(\);/);
  assert.match(src, /function pageHasPythonBlocks\(\)/);
  // Without Python blocks nothing boots; the only thing allowed is the opt-in cache preload.
  assert.match(src, /if \(!pageHasPythonBlocks\(\)\) \{[\s\S]*?CONFIG\.preload === true[\s\S]*?return;\s*\}/);
  assert.match(src, /document\.addEventListener\('DOMContentLoaded', run, \{ once: true \}\)/);
  // The wasm is never loaded eagerly: only named in the cache's core-file list.
  const code = src.split('\n').filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line)).join('\n');
  assert.equal((code.match(/pyodide\.asm\.wasm/g) || []).length, 1);
  assert.match(src, /CORE_FILES = \['pyodide-lock\.json', 'python_stdlib\.zip', 'pyodide\.asm\.wasm'\]/);
  assert.match(src, /script\.async = true/);
});

test('distribution bundles are generated from the runtime source', async () => {
  const minified = minify(src);

  for (const path of ['pytml.js', 'dist/pytml.js']) {
    assert.equal(await readFile(path, 'utf8'), src);
  }
  for (const path of ['pytml.min.js', 'dist/pytml.min.js']) {
    assert.equal(await readFile(path, 'utf8'), minified);
  }
});

test('boot locks interactive controls while Python loads', () => {
  assert.match(src, /html\.pytml-booting button/);
  assert.match(src, /html\.pytml-booting input/);
  assert.match(src, /pytml-boot-pill/);
  assert.match(src, /Python failed to load\. Refresh to retry/);
});

test('numbered Python blocks and inline UI preprocessor are present', () => {
  assert.match(src, /const PY_BLOCK = \/\^py\(\?:\\d\+\)\?\$\/i;/);
  assert.match(src, /const PY_INLINE_UI = \/\^\(btn\|input\|txt\|out\|box\|num\|slider\)\(\\d\*\)\$\/i;/);
  assert.match(src, /preprocessPythonBlock\(el\)/);
  assert.match(src, /kind === 'btn' \? 'button'/);
  assert.match(src, /createElement\(tagName\)/);
  assert.match(src, /insertBefore\(fragment, el\)/);
  assert.match(src, /node\.remove\(\)/);
});

test('inline UI supports btn1 through btn99 and unnumbered named tags', () => {
  const match = src.match(/const PY_INLINE_UI = (\/[^;]+;)/);
  assert.ok(match);
  assert.match(match[1], /\\d\*/);
});

test('the UI preprocessor does not use textContent as the source parser', () => {
  assert.match(src, /if \(child\.nodeType === Node\.TEXT_NODE\)/);
  assert.match(src, /code \+= child\.nodeValue \|\| ''/);
  assert.match(src, /code: processed\.code/);
});

test('normal DOM bindings, events, input(), joystick, and micropip remain available', () => {
  for (const token of [
    '_bind_all_dom', 'builtins.input = _pytml_input', 'addEventListener',
    'normalizeEvent', 'joystick', 'gamepads()', 'micropip.install'
  ]) assert.match(src, new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});

test('Python AST input transform compiles the AST directly', () => {
  assert.match(src, /ast\.fix_missing_locations\(tree\)/);
  assert.match(src, /compile\(tree, "<pytml>", "exec", flags=ast\.PyCF_ALLOW_TOP_LEVEL_AWAIT\)/);
  assert.doesNotMatch(src, /ast\.unparse\(tree\)/);
});

test('visible output is lazy and no persistent status blob is styled', () => {
  assert.match(src, /createOutputContainer\(\)/);
  assert.doesNotMatch(src, /\.pytml-status\{/);
  assert.doesNotMatch(src, /bottom:16px/);
});

test('calculator uses inline numbered buttons and not ordinary external calculator buttons', async () => {
  const html = await readFile('examples/calculator.html', 'utf8');
  assert.match(html, /<py1>/);
  assert.equal((html.match(/<btn\d+>/g) || []).length, 14);
  assert.doesNotMatch(html, /<button\b/);
  assert.match(html, /btn1\.on\("click"/);
});

test('demo gallery links to multiple runnable demos', async () => {
  const html = await readFile('demo.html', 'utf8');
  for (const page of ['calculator.html', 'counter.html', 'greeting.html', 'joystick.html', 'packages.html', 'beginner-2-7.html', 'secure-code.html', 'production-app.html', 'orbit-2-7.html', 'game-starter.html', 'game-space-shooter.html', 'game-gamepad.html', 'game-sound.html', 'game-sprites.html']) {
    assert.match(html, new RegExp(`examples/${page}`));
  }
});


test('minifier keeps Python indentation inside embedded modules', async () => {
  const minified = await readFile('pytml.min.js', 'utf8');
  assert.match(minified, /^class Element:\n    def __init__\(self, obj\):\n        self\._obj = obj$/m);
  assert.match(minified, /^class Canvas\(_pytml\.Element\):\n    """/m);
  assert.doesNotMatch(minified, /^def __init__/m);
});

test('persistent Pyodide cache is wired into boot with safe fallbacks', () => {
  assert.match(src, /const CACHE_PREFIX = 'pytml-pyodide-'/);
  assert.match(src, /caches\.open\(CACHE_NAME\)/);
  assert.match(src, /global\.fetch = async function pytmlCachedFetch/);
  assert.match(src, /installPyodideCache\(indexURL\)/);
  assert.match(src, /\\\.\(mjs\|js\)/); // loader scripts are never intercepted
  assert.match(src, /Pytml\.cache = PytmlCache/);
  for (const method of ['status', 'clear', 'preload', 'persist']) {
    assert.match(src, new RegExp(`async ${method}\\(`));
  }
  for (const flag of ['data-cache', 'data-persist', 'data-preload'].map((s) => s.replace('data-', ''))) {
    assert.ok(src.includes(`['cache', 'persist', 'preload']`) && flag);
  }
});

test('Game Kit is embedded and loaded lazily', () => {
  assert.match(src, /const GAME_MODULE = String\.raw`"""Pytml Game Kit/);
  assert.match(src, /_pytml_module\._install_game\(_pytml_game_source\)/);
  assert.match(src, /class _LazyGame\(_types\.ModuleType\)/);
  assert.match(src, /sys\.modules\['pytml\.game'\]|_sys\.modules\['pytml\.game'\]/);
  const names = src.match(/_GAME_NAMES = frozenset\((\[[^\]]+\])\)/)[1];
  for (const name of ['Canvas', 'loop', 'controls', 'keys', 'gamepad', 'sfx', 'SpriteSheet', 'Animation', 'HighScores', 'dpad', 'touch_button', 'Vec2', 'Rect']) {
    assert.ok(names.includes(`'${name}'`), `${name} should be exported`);
  }
});

test('embedded Python never contains characters that break String.raw templates', () => {
  const game = src.match(/const GAME_MODULE = String\.raw`([\s\S]*?)`;/)[1];
  const py = src.match(/const PYTHON_MODULE = String\.raw`([\s\S]*?)`;/)[1];
  assert.ok(!game.includes('${'));
  assert.ok(!game.includes('`'));
  assert.ok(!py.includes('${'));
  assert.ok(!py.includes('`'));
});

test('load_image does not force CORS, so local and non-CORS images load', () => {
  assert.doesNotMatch(src, /^\s*img\.crossOrigin = 'anonymous';/m);
  assert.match(src, /if \(cors\) img\.crossOrigin = 'anonymous'/);
});

test('2.7.0 beginner syntax helpers and element shortcuts are present', () => {
  for (const token of [
    'def on(target,', 'def every(seconds,', 'def after(seconds,',
    'async def ask(prompt=', 'def say(*args,', 'def save(key, value):',
    'def load(key, default=None):', 'def forget(key):',
    'def num(self):', 'def show(self):', 'def hide(self):',
    'def toggle(self):', 'def css(self, name, value=None):',
    'def click(self, callback=None', 'def submit(self, callback=None'
  ]) {
    assert.ok(src.includes(token), `Expected beginner helper token: ${token}`);
  }
});

test('2.7.0 Secure Code bridge, <py secure="...">, and zero-server <py sealed="..."> are present', () => {
  for (const token of [
    'class SecureError', 'class SecureBridge', 'class SealedBridge',
    'def secure(endpoint,', 'async def sealed(source_or_url,',
    'async def secure_send(', 'async def secure_receive(',
    'async def secure_call(', 'def _register_secure(',
    'def _register_sealed(', 'registerSecureBridge(block)',
    'registerSealedBridge(block)', 'async unsealBundle(',
    'Pytml.seal =', 'Pytml.unseal =',
    'async http_request(', 'data-pytml-secure', 'sealedInline'
  ]) {
    assert.ok(src.includes(token), `Expected secure/sealed token: ${token}`);
  }
});

test('tools/seal.mjs auto-seals HTML <py sealed="login.py"> and supports --strip', async () => {
  const { mkdtemp, writeFile, readFile: rf, rm, access } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const run = promisify(execFile);

  const dir = await mkdtemp(join(tmpdir(), 'pytml-seal-'));
  try {
    const pyFile = join(dir, 'login.py');
    const htmlFile = join(dir, 'page.html');
    await writeFile(pyFile, 'SECRET = "top-secret-42"\ndef check(p): return p == SECRET\n', 'utf8');
    await writeFile(htmlFile, '<py id="auth" sealed="login.py"></py>\n', 'utf8');

    await run('node', ['tools/seal.mjs', htmlFile, '--strip']);

    const pysec = await rf(join(dir, 'login.pysec'), 'utf8');
    assert.match(pysec, /"magic":"pytml-sealed-v1"/);
    assert.doesNotMatch(pysec, /top-secret-42/);
    await assert.rejects(access(pyFile));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('seal.html provides a zero-CLI browser sealer that builds valid PKZIP archives', async () => {
  const html = await readFile('seal.html', 'utf8');
  assert.match(html, /window\.Pytml\.seal/);
  assert.match(html, /PytmlBrowserSealer = \{ createZipBytes, createZipBlob, crc32 \}/);

  const { JSDOM } = await import('jsdom');
  const inlineScript = html.match(/<script>\s*\(function \(\) \{([\s\S]*?)\}\)\(\);\s*<\/script>/)[0];
  const dom = new JSDOM(`<!doctype html><body>
    <div id="dropzone"></div><input id="filePicker"><input id="folderPicker"><ul id="fileList"></ul>
    <button id="pickFilesBtn"></button><button id="pickFolderBtn"></button>
    <button id="loadSampleBtn"></button><button id="clearBtn"></button>
    <button id="tabFiles"></button><button id="tabPaste"></button>
    <div id="paneFiles"></div><div id="panePaste"></div>
    <textarea id="pasteHtml"></textarea><input id="pastePyName"><textarea id="pastePy"></textarea>
    <button id="applyPasteBtn"></button>
    <input type="checkbox" id="optInline" checked><input type="checkbox" id="optStrip" checked><input type="checkbox" id="optSealAllPy">
    <input id="optKey"><button id="downloadZipBtn"></button><button id="downloadHtmlBtn"></button>
    <div id="statusBox"></div>${inlineScript}</body>`, {
    runScripts: 'dangerously',
    beforeParse(w) {
      w.TextEncoder = TextEncoder;
      w.TextDecoder = TextDecoder;
    }
  });

  const { createZipBytes } = dom.window.PytmlBrowserSealer;
  const buf = createZipBytes(new Map([['index.html', new TextEncoder().encode('<h1>hi</h1>')]]));
  assert.equal(buf[0], 0x50); // 'P'
  assert.equal(buf[1], 0x4b); // 'K'
  assert.equal(buf[2], 0x03);
  assert.equal(buf[3], 0x04);
  dom.window.close();
});

test('api/seal.mjs blocks direct downloads of sealed .py files and encrypts on fetch', async () => {
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { default: sealHandler, isProtectedPyRequest } = await import('../api/seal.mjs');

  const dir = await mkdtemp(join(tmpdir(), 'pytml-live-seal-'));
  try {
    await writeFile(join(dir, 'index.html'), '<py id="auth" sealed="login.py"></py>\n', 'utf8');
    await writeFile(join(dir, 'login.py'), 'SECRET = "vault-999"\ndef check(v): return v == SECRET\n', 'utf8');
    await writeFile(join(dir, 'public.py'), 'print("hello")\n', 'utf8');

    assert.equal(await isProtectedPyRequest('/login.py', dir), true);
    assert.equal(await isProtectedPyRequest('/public.py', dir), false);

    const invoke = async (url, headers = {}) => {
      let statusCode = 0;
      let body = '';
      const res = {
        writeHead(s) { statusCode = s; },
        end(chunk) { body += chunk || ''; }
      };
      await sealHandler({ method: 'GET', url, headers }, res, dir);
      return { statusCode, body };
    };

    const directBlocked = await invoke('/api/seal?src=/login.py&direct=1');
    assert.equal(directBlocked.statusCode, 403);
    assert.doesNotMatch(directBlocked.body, /vault-999/);

    const noHandshake = await invoke('/api/seal?src=/login.py');
    assert.equal(noHandshake.statusCode, 403);

    const sealedResp = await invoke('/api/seal?src=/login.py', { 'x-pytml-seal': '1' });
    assert.equal(sealedResp.statusCode, 200);
    assert.match(sealedResp.body, /"magic":"pytml-sealed-v1"/);
    assert.match(sealedResp.body, /"alg":"AES-GCM"/);
    assert.doesNotMatch(sealedResp.body, /vault-999/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('2.7.0 production helpers (<py worker>, packages, read_file, download, params, copy_text, on_error) exist', async () => {
  for (const token of [
    'class WorkerBridge', 'def _register_worker(', 'createWorkerBridge(',
    'registerWorkerBridge(', 'installPackages(', 'parsePackageList(',
    'async def install(', 'def download(', 'async def read_file(',
    'def params(', 'async def copy_text(', 'def on_error(',
    '_dispatch_python_error', 'pytml:error', 'data-packages'
  ]) {
    assert.ok(src.includes(token), `Expected production helper token: ${token}`);
  }

  const prodDemo = await readFile('examples/production-app.html', 'utf8');
  assert.match(prodDemo, /<py id="engine" worker>/);
  assert.match(prodDemo, /read_file\(/);
  assert.match(prodDemo, /download\(/);
  assert.match(prodDemo, /params\(/);
  assert.match(prodDemo, /@on_error/);
  assert.match(prodDemo, /progress\(/);
  assert.match(prodDemo, /@engine\.on\("progress"\)/);

  const prodDocs = await readFile('docs/PRODUCTION_APPS.md', 'utf8');
  assert.match(prodDocs, /<py id="engine" worker/);
  assert.match(prodDocs, /<py fast>/);
  assert.match(prodDocs, /read_file/);
  assert.match(prodDocs, /mount\(/);
});

test('2.7.0 dual runtime (<py fast> MicroPython), VFS mounting (files/mount), and two-way Worker UI + SharedArrayBuffer exist', () => {
  for (const token of [
    'MICROPYTHON_VERSION', 'MICROPYTHON_URL', 'parseFileSpecs(', 'normalizeRuntimeName(',
    'detectRuntime(', 'loadMicroPythonRuntime(', 'async mountFiles(',
    'async def mount(', 'def _dispatch_worker_event(', 'pytml:worker-event',
    'applyWorkerUI(', 'SharedArrayBuffer', 'Atomics.wait', 'Atomics.notify',
    'sharedMemorySupported', 'data-runtime', 'data-files', 'micropythonLoader'
  ]) {
    assert.ok(src.includes(token), `Expected edge-closing token: ${token}`);
  }
});

test('server.js enforces express-rate-limit and never exposes __dirname via express.static', async () => {
  const serverSrc = await readFile('server.js', 'utf8');
  assert.match(serverSrc, /import rateLimit from 'express-rate-limit'/);
  assert.match(serverSrc, /app\.set\('trust proxy', 1\)/);
  assert.doesNotMatch(serverSrc, /express\.static\(__dirname/);
  assert.match(serverSrc, /PUBLIC_ROOT_FILES/);
  for (const route of ['/api/seal', '/bot', '/seal', '/HOF']) {
    assert.ok(serverSrc.includes(route), `Expected guarded route ${route} in server.js`);
  }
});

test('checked-in example .pysec bundles contain no embedded key wrapping or hardcoded credentials', async () => {
  const loginStub = JSON.parse(await readFile('examples/login.pysec', 'utf8'));
  assert.equal(loginStub.disabled, true);
  assert.equal(loginStub.k, undefined);
  assert.equal(loginStub.m, undefined);
  assert.equal(loginStub.data, undefined);

  const pbkdf2Bundle = JSON.parse(await readFile('examples/secret-logic.pysec', 'utf8'));
  assert.equal(pbkdf2Bundle.magic, 'pytml-sealed-v1');
  assert.equal(pbkdf2Bundle.alg, 'AES-GCM-PBKDF2');
  assert.ok(pbkdf2Bundle.salt && pbkdf2Bundle.iv && pbkdf2Bundle.data);
  assert.equal(pbkdf2Bundle.k, undefined);
  assert.equal(pbkdf2Bundle.m, undefined);
});

test('Element exposes disabled property and examples/orbit-2-7.html renders <py worker> arena', async () => {
  assert.match(src, /def disabled\(self\):/);
  assert.match(src, /def disabled\(self, value\):/);
  assert.match(src, /get disabled\(\)/);
  assert.match(src, /set disabled\(/);

  const orbit = await readFile('examples/orbit-2-7.html', 'utf8');
  assert.match(orbit, /<py id="cosmos_worker" worker>/);
  assert.match(orbit, /await cosmos_worker\.forecast_system/);
});


