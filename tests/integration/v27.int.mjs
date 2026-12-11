import assert from 'node:assert/strict';
import { boot } from './harness.mjs';

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ok - ${name}`);
  } catch (err) {
    console.error(`  FAIL - ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

console.log('Pytml 2.7.0 beginner syntax & secure code integration:');

await test('inline named UI tags (<txt>, <num>, <slider>, <btn>, <out>, <box>) and .num / .css / .show / .hide', async () => {
  const env = await boot({
    html: `
      <py>
        <txt id="name">Your name</txt>
        <num id="qty" value="3"></num>
        <slider id="scale" min="1" max="5" value="2"></slider>
        <btn id="go">Go</btn>
        <out id="res">waiting</out>
        <box id="panel">Secret Panel</box>

        @on(go)
        def handle():
            total = qty.num * scale.num
            say(f"{name.value}:{total}", to=res)
            panel.css({"color": "rgb(10, 20, 30)"})
            panel.toggle()
      </py>
    `
  });

  const { document } = env;
  assert.equal(document.getElementById('name').placeholder, 'Your name');
  assert.equal(document.getElementById('qty').type, 'number');
  assert.equal(document.getElementById('scale').type, 'range');
  assert.equal(document.getElementById('go').textContent, 'Go');
  assert.equal(document.getElementById('res').textContent, 'waiting');

  document.getElementById('name').value = 'Ada';
  document.getElementById('go').click();
  await env.frames(1);
  assert.equal(document.getElementById('res').textContent, 'Ada:6');
  assert.equal(document.getElementById('panel').style.color, 'rgb(10, 20, 30)');
  assert.equal(document.getElementById('panel').style.display, 'none');

  document.getElementById('go').click();
  await env.frames(1);
  assert.equal(document.getElementById('panel').style.display, '');
  env.close();
});

await test('@btn.click, @on(input), @on(form) submit prevent, and 0-arg handlers', async () => {
  const env = await boot({
    html: `
      <form id="f"><input id="field" value="hi"><button id="b" type="button">B</button></form>
      <div id="status"></div>
      <py>
        hits = []

        @b.click
        def clicked():
            hits.append("click")

        @on(field)
        def typed():
            hits.append("input:" + field.value)

        @on(f)
        def submitted():
            hits.append("submit")
            status.text = ",".join(hits)
      </py>
    `
  });

  const { document, window } = env;
  document.getElementById('b').click();
  document.getElementById('field').value = 'world';
  document.getElementById('field').dispatchEvent(new window.Event('input', { bubbles: true }));
  const submitEv = new window.Event('submit', { bubbles: true, cancelable: true });
  document.getElementById('f').dispatchEvent(submitEv);
  await env.frames(1);

  assert.equal(submitEv.defaultPrevented, true);
  assert.equal(document.getElementById('status').textContent, 'click,input:world,submit');
  env.close();
});

await test('timers (@every / @after) and JSON storage (save / load / forget)', async () => {
  const env = await boot({
    html: `
      <div id="ticks">0</div>
      <py>
        count = 0
        @every(0.02)
        def pulse():
            global count
            count += 1
            ticks.text = str(count)
            if count >= 3:
                pulse.stop()

        done_once = False
        @after(0.01)
        def once():
            global done_once
            done_once = True

        save("profile", {"name": "Sam", "lvl": 7})
        loaded = load("profile")
        forget("profile")
        after_forget = load("profile", "missing")
      </py>
    `
  });

  await new Promise((r) => setTimeout(r, 150));
  assert.ok(Number(env.document.getElementById('ticks').textContent) >= 3);
  const res = await env.py('[done_once, loaded["name"], loaded["lvl"], after_forget]');
  const arr = res.toJs();
  assert.deepEqual(arr, [true, 'Sam', 7, 'missing']);
  env.close();
});

await test('ask() AST transformation works both bare and with await', async () => {
  const env = await boot({
    html: `
      <py>
        a = ask("First?")
        b = await ask("Second?")
        say(f"{a}+{b}")
      </py>
    `,
    waitReady: false
  });

  const waitForPrompt = async () => {
    for (let i = 0; i < 100; i++) {
      const inp = env.document.querySelector('.pytml-input-field');
      if (inp) return inp;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('ask() prompt never appeared');
  };

  const inp1 = await waitForPrompt();
  inp1.value = 'one';
  env.document.querySelector('.pytml-input-submit').click();

  const inp2 = await waitForPrompt();
  inp2.value = 'two';
  env.document.querySelector('.pytml-input-submit').click();

  await new Promise((r) => {
    const check = () => (env.output().includes('one+two') ? r() : setTimeout(check, 20));
    check();
  });
  assert.ok(env.output().includes('one+two'));
  env.close();
});

await test('Secure Code bridge exchanges JSON values without fetching or exposing external Python code', async () => {
  const requests = [];
  const origFetch = globalThis.fetch;

  const env = await boot({
    setup() {
      globalThis.fetch = async (url, opts = {}) => {
        requests.push({ url: String(url), method: opts.method || 'GET', headers: opts.headers || {}, body: opts.body || null });
        if (String(url).startsWith('https://secure.test/secret-py')) {
          if ((opts.method || 'GET') === 'GET') {
            return {
              ok: true,
              status: 200,
              statusText: 'OK',
              text: async () => JSON.stringify({ ok: true, data: { mode: 'blinded', version: 2 } })
            };
          }
          const payload = JSON.parse(opts.body);
          if (payload.action === 'score') {
            const pts = (payload.data.hits || 0) * 10;
            return {
              ok: true,
              status: 200,
              statusText: 'OK',
              text: async () => JSON.stringify({ ok: true, result: { points: pts, rank: 'S' } })
            };
          }
          return {
            ok: true,
            status: 200,
            statusText: 'OK',
            text: async () => JSON.stringify({ ok: true, result: { echoed: payload.data } })
          };
        }
        return origFetch(url, opts);
      };
    },
    html: `
      <py id="vault" secure="https://secure.test/secret-py" data-token="tok-123"></py>
      <div id="out"></div>
      <py>
        info = await vault.receive()
        scored = await vault.score(hits=4)
        sent = await secure_send("https://secure.test/secret-py", {"x": 9}, token="tok-123")
        out.text = f"{info['mode']}:{scored['points']}:{scored['rank']}:{sent['echoed']['x']}"
      </py>
    `
  });

  globalThis.fetch = origFetch;
  assert.equal(env.document.getElementById('out').textContent, 'blinded:40:S:9');
  assert.equal(requests.length, 3);
  assert.equal(requests[0].method, 'GET');
  assert.equal(requests[0].headers.Authorization, 'Bearer tok-123');
  assert.equal(requests[1].method, 'POST');
  assert.deepEqual(JSON.parse(requests[1].body), { data: { hits: 4 }, action: 'score' });
  env.close();
});

await test('<py isolated> keeps top-level variables separate while preserving DOM bindings', async () => {
  const env = await boot({
    html: `
      <div id="res"></div>
      <py isolated>
        secret_var = 42
        res.text = "iso-ok"
      </py>
      <py>
        has_secret = "secret_var" in globals()
      </py>
    `
  });

  assert.equal(env.document.getElementById('res').textContent, 'iso-ok');
  const hasSecret = await env.py('has_secret');
  assert.equal(hasSecret, false);
  env.close();
});

await test('Zero-server <py sealed="..."> executes encrypted bundle in isolated sandbox without disclosing secrets', async () => {
  const secretSource = `
_INTERNAL_SALT = "never-exposed-42"
PROMO = {"PYTML27": 27}

def status():
    return {"mode": "sealed-static", "ok": True}

def verify(code=""):
    c = str(code).strip().upper()
    return {"valid": c in PROMO, "discount": PROMO.get(c, 0)}
`;
  const origFetch = globalThis.fetch;
  let sealedPayload = null;
  let lockedPayload = null;

  // Create sealed bundles directly via runtime Pytml.seal inside jsdom setup
  const env = await boot({
    setup(e) {
      Object.defineProperty(e.window, 'crypto', { value: globalThis.crypto, configurable: true });
    },
    html: `<div id="seal-boot">ok</div>`,
    waitReady: false
  });

  sealedPayload = await env.window.Pytml.seal(secretSource);
  lockedPayload = await env.window.Pytml.seal(secretSource, { key: 'pass-99', portable: true });
  assert.ok(!sealedPayload.includes('never-exposed-42'));
  assert.ok(!sealedPayload.includes('PYTML27'));
  assert.ok(!lockedPayload.includes('never-exposed-42'));
  env.close();

  const env2 = await boot({
    setup(e) {
      Object.defineProperty(e.window, 'crypto', { value: globalThis.crypto, configurable: true });
      globalThis.fetch = async (url, opts = {}) => {
        if (String(url).endsWith('/secret.pysec')) {
          return { ok: true, status: 200, statusText: 'OK', text: async () => sealedPayload };
        }
        if (String(url).endsWith('/locked.pysec')) {
          return { ok: true, status: 200, statusText: 'OK', text: async () => lockedPayload };
        }
        return origFetch(url, opts);
      };
    },
    html: `
      <py id="local_vault" sealed="https://game.test/secret.pysec"></py>
      <py id="locked_vault" sealed="https://game.test/locked.pysec" data-key="pass-99"></py>
      <div id="out"></div>
      <py>
        st = await local_vault.receive()
        v1 = await local_vault.verify(code="pytml27")
        v2 = await locked_vault.verify(code="nope")
        leaked = "_INTERNAL_SALT" in globals() or hasattr(local_vault, "_INTERNAL_SALT")
        out.text = f"{st['mode']}:{v1['valid']}:{v1['discount']}:{v2['valid']}:{leaked}"
      </py>
    `
  });

  globalThis.fetch = origFetch;
  assert.equal(env2.document.getElementById('out').textContent, 'sealed-static:True:27:False:False');
  env2.close();
});

await test('<py sealed="login.py"> auto-resolves login.pysec without fetching login.py, supports inline data-seal, dev .py fallback, and positional args', async () => {
  const loginSource = `
_USERS = {"demo": "pytml27"}
def verify_login(username="", password=""):
    return {"ok": _USERS.get(str(username)) == str(password), "user": username}
`;
  const devSource = `
_DEV_TOKEN = "hidden-in-mem"
def ping(x):
    return f"pong:{x}"
`;
  const origFetch = globalThis.fetch;

  const envBoot = await boot({
    setup(e) { Object.defineProperty(e.window, 'crypto', { value: globalThis.crypto, configurable: true }); },
    html: `<div id="b">ok</div>`,
    waitReady: false
  });
  const loginSealed = await envBoot.window.Pytml.seal(loginSource);
  envBoot.close();

  const fetchedUrls = [];
  const env = await boot({
    setup(e) {
      Object.defineProperty(e.window, 'crypto', { value: globalThis.crypto, configurable: true });
      globalThis.fetch = async (url, opts = {}) => {
        const u = String(url);
        fetchedUrls.push(u);
        if (u.endsWith('/login.pysec')) {
          return { ok: true, status: 200, statusText: 'OK', text: async () => loginSealed };
        }
        if (u.endsWith('/login.py')) {
          throw new Error('login.py must NOT be requested when login.pysec exists');
        }
        if (u.endsWith('/dev_only.pysec') || u.endsWith('/dev_only.py.pysec')) {
          return { ok: false, status: 404, statusText: 'Not Found', text: async () => '' };
        }
        if (u.endsWith('/dev_only.py')) {
          return { ok: true, status: 200, statusText: 'OK', text: async () => devSource };
        }
        return origFetch(url, opts);
      };
    },
    html: `
      <py id="auth" sealed="https://static.test/login.py"></py>
      <py id="dev" sealed="https://static.test/dev_only.py"></py>
      <py id="inline_auth" sealed="login.py" data-seal='${loginSealed.replace(/'/g, '&#39;')}'></py>
      <div id="out"></div>
      <py>
        r1 = await auth.verify_login("demo", "pytml27")
        r2 = await inline_auth.verify_login("demo", "wrong")
        r3 = await dev.ping(9)
        leaked = ("_USERS" in globals()) or ("_DEV_TOKEN" in globals())
        out.text = f"{r1['ok']}:{r2['ok']}:{r3}:{leaked}"
      </py>
    `
  });

  globalThis.fetch = origFetch;
  assert.equal(env.document.getElementById('out').textContent, 'True:False:pong:9:False');
  assert.ok(fetchedUrls.some((u) => u.endsWith('/login.pysec')));
  assert.ok(!fetchedUrls.some((u) => u.endsWith('/login.py')));
  env.close();
});

await test('<py sealed="live.py"> encrypts via same-origin /api/seal without fetching /live.py', async () => {
  const { sealPythonSource } = await import('../../api/seal.mjs');
  const liveSource = `
_API_SECRET = "edge-sealed-token"
def check_live(code):
    return code == _API_SECRET
`;
  const origFetch = globalThis.fetch;
  const requests = [];

  const env = await boot({
    setup(e) {
      Object.defineProperty(e.window, 'crypto', { value: globalThis.crypto, configurable: true });
      globalThis.fetch = async (url, opts = {}) => {
        const u = String(url);
        const hdrs = opts?.headers || {};
        requests.push({ url: u, sealHeader: hdrs['X-Pytml-Seal'] || hdrs['x-pytml-seal'] || '' });
        if (u.endsWith('/live.pysec') || u.endsWith('/live.py.pysec')) {
          return { ok: false, status: 404, statusText: 'Not Found', text: async () => '' };
        }
        if (u.includes('/api/seal?src=%2Flive.py')) {
          assert.equal(hdrs['X-Pytml-Seal'], '1');
          const encrypted = JSON.stringify(await sealPythonSource(liveSource));
          assert.ok(!encrypted.includes('edge-sealed-token'));
          return { ok: true, status: 200, statusText: 'OK', text: async () => encrypted };
        }
        if (u.endsWith('/live.py')) {
          throw new Error('/live.py must NOT be requested when /api/seal succeeds');
        }
        return origFetch(url, opts);
      };
    },
    html: `
      <py id="live_vault" sealed="live.py"></py>
      <div id="out"></div>
      <py>
        ok_match = await live_vault.check_live("edge-sealed-token")
        bad_match = await live_vault.check_live("nope")
        leaked = "_API_SECRET" in globals()
        out.text = f"{ok_match}:{bad_match}:{leaked}"
      </py>
    `
  });

  globalThis.fetch = origFetch;
  assert.equal(env.document.getElementById('out').textContent, 'True:False:False');
  assert.ok(requests.some((r) => r.url.includes('/api/seal?src=%2Flive.py') && r.sealHeader === '1'));
  assert.ok(!requests.some((r) => r.url.endsWith('/live.py')));
  env.close();
});

await test('Production browser I/O helpers (params, read_file, download, copy_text, @on_error) and packages="..."', async () => {
  const loadedPkgs = [];
  let copiedText = '';
  let downloaded = null;

  const env = await boot({
    setup(e) {
      e.dom.reconfigure({ url: 'https://app.test/?view=sales&region=EMEA' });
      Object.defineProperty(e.window.navigator, 'clipboard', {
        value: { writeText: async (t) => { copiedText = t; } },
        configurable: true
      });
      e.window.URL.createObjectURL = (blob) => {
        downloaded = { type: blob.type, size: blob.size };
        return 'blob:pytml-test';
      };
      e.window.URL.revokeObjectURL = () => {};
      e.window.HTMLAnchorElement.prototype.click = function () {};
    },
    html: `
      <input type="file" id="upload">
      <div id="out"></div>
      <div id="err_out"></div>
      <py>
        q = params()
        ok_copy = await copy_text("copied-val")
        download("out.csv", "a,b\\n1,2", "text/csv")

        errors = []
        @on_error
        def catch_err(msg):
            errors.append(msg)
            err_out.text = msg

        out.text = f"{q['view']}:{q['region']}:{ok_copy}"
      </py>
    `
  });

  // Mock loadPackage to verify declarative packages="..." and await install(...)
  env.window.pyodide.loadPackage = async (pkg) => {
    loadedPkgs.push(pkg);
  };
  await env.window.pytmlInstance.installPackages(['numpy', 'pandas']);
  await env.py('await install("pyyaml")');

  // Test read_file() on <input type="file">
  const fileEl = env.document.getElementById('upload');
  Object.defineProperty(fileEl, 'files', {
    value: [{
      name: 'data.csv',
      size: 7,
      type: 'text/csv',
      text: async () => 'x,y\n1,2',
      arrayBuffer: async () => new TextEncoder().encode('x,y\n1,2').buffer
    }],
    configurable: true
  });
  const fileRes = await env.py('f = await read_file(upload); [f["name"], f["size"], f["text"]]');
  assert.deepEqual(fileRes.toJs(), ['data.csv', 7, 'x,y\n1,2']);

  // Trigger error hook + pytml:error DOM event
  let domErr = '';
  env.document.addEventListener('pytml:error', (ev) => { domErr = ev.detail.message; });
  env.window.pytmlInstance.addError('boom-test');

  assert.equal(env.document.getElementById('out').textContent, 'sales:EMEA:True');
  assert.equal(copiedText, 'copied-val');
  assert.equal(downloaded.type, 'text/csv');
  assert.ok(downloaded.size > 0);
  assert.deepEqual(loadedPkgs, ['numpy', 'pandas', 'pyyaml']);
  assert.equal(env.document.getElementById('err_out').textContent, 'boom-test');
  assert.equal(domErr, 'boom-test');
  env.close();
});

await test('<py worker> executes off-thread via WorkerBridge RPC and falls back cleanly when Worker is unavailable', async () => {
  const workerCalls = [];
  const env = await boot({
    config: {
      workerFactory(workerCode, meta) {
        assert.match(workerCode, /import\(cfg\.moduleURL\)/);
        assert.match(meta.moduleURL, /pyodide\.mjs$/);
        assert.deepEqual([...meta.packages], ['numpy']);
        return {
          onmessage: null,
          onerror: null,
          postMessage(msg) {
            workerCalls.push(msg);
            setTimeout(() => {
              if (msg.type === 'init') {
                this.onmessage?.({ data: { id: msg.id, ok: true } });
              } else {
                const payload = JSON.parse(msg.payloadJson || '{}');
                const args = payload.__posargs__ || [];
                const total = args.reduce((a, b) => a + b, 0);
                this.onmessage?.({ data: { id: msg.id, ok: true, result: JSON.stringify({ sum: total, action: msg.action }) } });
              }
            }, 5);
          },
          terminate() {
            workerCalls.push({ type: 'terminated' });
          }
        };
      }
    },
    html: `
      <py id="engine" worker packages="numpy">
        def summarize(a, b):
            return {"sum": a + b, "action": "summarize"}
      </py>
      <div id="out"></div>
      <py>
        res = await engine.summarize(15, 27)
        is_w = getattr(engine, "is_worker", False)
        engine.terminate()
        out.text = f"{res['sum']}:{res['action']}:{is_w}"
      </py>
    `
  });

  assert.equal(env.document.getElementById('out').textContent, '42:summarize:True');
  assert.ok(workerCalls.some((m) => m.type === 'init'));
  assert.ok(workerCalls.some((m) => m.type === 'call' && m.action === 'summarize'));
  assert.ok(workerCalls.some((m) => m.type === 'terminated'));
  env.close();

  // Verify fallback in environments without Web Worker (e.g., jsdom without workerFactory)
  const envFallback = await boot({
    html: `
      <py id="fallback_eng" worker>
        def double(x):
            return x * 2
      </py>
      <div id="out"></div>
      <py>
        val = await fallback_eng.double(21)
        out.text = str(val)
      </py>
    `
  });
  assert.equal(envFallback.document.getElementById('out').textContent, '42');
  envFallback.close();
});

await test('VFS mounting (<py files="..."> and await mount(...)) loads helper modules and datasets into Python FS', async () => {
  const origFetch = globalThis.fetch;
  const env = await boot({
    setup() {
      globalThis.fetch = async (url, opts = {}) => {
        const u = String(url);
        if (u.endsWith('/helpers_vfs.py')) {
          return {
            ok: true, status: 200, statusText: 'OK',
            arrayBuffer: async () => new TextEncoder().encode('def greet(n): return f"hello-{n}"\n').buffer
          };
        }
        if (u.endsWith('/data/info.csv')) {
          return {
            ok: true, status: 200, statusText: 'OK',
            arrayBuffer: async () => new TextEncoder().encode('k,v\nalpha,99\n').buffer
          };
        }
        if (u.endsWith('/extra.txt')) {
          return {
            ok: true, status: 200, statusText: 'OK',
            arrayBuffer: async () => new TextEncoder().encode('dynamic-mount-ok').buffer
          };
        }
        return origFetch(url, opts);
      };
    },
    html: `
      <div id="out"></div>
      <py files="helpers_vfs.py -> https://vfs.test/helpers_vfs.py, data/info.csv -> https://vfs.test/data/info.csv">
        import helpers_vfs
        with open("data/info.csv", "r") as f:
            csv_line = f.read().strip().splitlines()[1]
        await mount("https://vfs.test/extra.txt")
        with open("extra.txt", "r") as f2:
            dyn = f2.read().strip()
        out.text = f"{helpers_vfs.greet('vfs')}|{csv_line}|{dyn}"
      </py>
    `
  });

  globalThis.fetch = origFetch;
  assert.equal(env.document.getElementById('out').textContent, 'hello-vfs|alpha,99|dynamic-mount-ok');
  env.close();
});

await test('Two-way <py worker>: live UI updates, @engine.on("progress"), DOM RPC read, vfsFiles forwarding, and fallback parity', async () => {
  const origFetch = globalThis.fetch;
  const workerCalls = [];
  const mainReplies = [];
  let forwardedVfs = [];

  const env = await boot({
    setup() {
      globalThis.fetch = async (url, opts = {}) => {
        if (String(url).endsWith('/cfg.json')) {
          return {
            ok: true, status: 200, statusText: 'OK',
            arrayBuffer: async () => new TextEncoder().encode('{"scale": 3}').buffer
          };
        }
        return origFetch(url, opts);
      };
    },
    config: {
      workerFactory(workerCode, meta) {
        assert.match(workerCode, /_pytmlPostUI/);
        assert.match(workerCode, /_pytmlPostEvent/);
        assert.match(workerCode, /_syncReadMain/);
        forwardedVfs = meta.vfsFiles.map((f) => f.path);
        return {
          onmessage: null,
          onerror: null,
          postMessage(msg) {
            if (msg.type === 'rpc_main_reply') {
              mainReplies.push(msg);
              return;
            }
            workerCalls.push(msg);
            if (msg.type === 'init') {
              setTimeout(() => this.onmessage?.({ data: { id: msg.id, ok: true } }), 5);
              return;
            }
            // Simulate worker pushing UI text + live progress + asking main thread for input value
            this.onmessage?.({ data: { type: 'ui', op: 'text', target: 'live_status', value: 'streaming-ui' } });
            this.onmessage?.({ data: { type: 'event', event: 'progress', dataJson: JSON.stringify({ value: 55, label: 'Crunching' }) } });
            this.onmessage?.({ data: { type: 'rpc_main', reqId: 77, op: 'get', target: 'user_in', prop: 'value' } });
            setTimeout(() => {
              this.onmessage?.({ data: { id: msg.id, ok: true, result: JSON.stringify({ done: true }) } });
            }, 15);
          },
          terminate() {}
        };
      }
    },
    html: `
      <input id="user_in" value="dom-secret-val">
      <div id="live_status">idle</div>
      <div id="prog_out">0%</div>
      <div id="done_out"></div>
      <py id="engine" worker files="cfg.json -> https://vfs.test/cfg.json">
        def run_job():
            progress(55, "Crunching")
            ui.text("live_status", "streaming-ui")
            return {"done": True}
      </py>
      <py>
        events = []
        @engine.on("progress")
        def handle_prog(info):
            events.append(info)
            prog_out.text = f"{info['value']}%:{info['label']}"

        res = await engine.run_job()
        done_out.text = str(res["done"])
      </py>
    `
  });

  globalThis.fetch = origFetch;
  assert.deepEqual([...forwardedVfs], ['cfg.json']);
  assert.equal(env.document.getElementById('live_status').textContent, 'streaming-ui');
  assert.equal(env.document.getElementById('prog_out').textContent, '55%:Crunching');
  assert.equal(env.document.getElementById('done_out').textContent, 'True');
  assert.equal(mainReplies.length, 1);
  assert.equal(mainReplies[0].reqId, 77);
  assert.equal(mainReplies[0].ok, true);
  assert.equal(mainReplies[0].value, 'dom-secret-val');
  env.close();

  // Verify fallback path also supports progress(), ui.text(), and @engine.on("progress")
  const envFallback = await boot({
    html: `
      <div id="fb_status">wait</div>
      <div id="fb_prog"></div>
      <py id="fb_eng" worker>
        def work():
            progress(100, "FallbackOK")
            ui.text("fb_status", "fb-updated")
            return "ok"
      </py>
      <py>
        @fb_eng.on("progress")
        def on_fb(info):
            fb_prog.text = f"{info['value']}:{info['label']}"
        await fb_eng.work()
      </py>
    `
  });
  assert.equal(envFallback.document.getElementById('fb_status').textContent, 'fb-updated');
  assert.equal(envFallback.document.getElementById('fb_prog').textContent, '100:FallbackOK');
  envFallback.close();
});

await test('<py fast> selects MicroPython runtime cleanly without loading Pyodide', async () => {
  const ranCommands = [];
  const writtenFiles = new Map();
  const globalsStore = new Map();

  const env = await boot({
    setup(e) {
      // Fail loudly if Pyodide is ever requested for a <py fast> page
      e.window.loadPyodide = async () => {
        throw new Error('Pyodide must NOT load when only <py fast> blocks exist');
      };
    },
    config: {
      micropythonLoader(opts) {
        assert.match(opts.scriptURL, /micropython\.mjs/);
        return {
          FS: {
            writeFile(p, data) {
              writtenFiles.set(p, typeof data === 'string' ? data : new TextDecoder().decode(data));
            }
          },
          globals: {
            get(k) { return globalsStore.get(k); },
            set(k, v) { globalsStore.set(k, v); },
            delete(k) { globalsStore.delete(k); }
          },
          async runPythonAsync(code) {
            ranCommands.push(String(code));
          }
        };
      }
    },
    html: `
      <py fast>
        print("micropython-fast-boot")
      </py>
    `
  });

  assert.equal(env.window.pytmlInstance.runtime, 'micropython');
  assert.ok(writtenFiles.has('/pytml.py'));
  assert.ok(ranCommands.some((c) => c.includes('import pytml')));
  assert.ok(ranCommands.some((c) => c.includes('micropython-fast-boot')));
  env.close();
});

console.log(`Passed ${passed} integration test(s)`);
process.exit(process.exitCode || 0);
