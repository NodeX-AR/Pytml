"""Python-side API reference for Pytml 2.7.0.

The browser distribution provides this module dynamically through Pyodide.
"""

# The authoritative implementation is embedded by pytml.js so a CDN user does
# not need a separate Python package download. This file documents the module
# surface for source builds, editors and contributors.

version = "2.7.0"
pyodide_version = "314.0.7"


class Event(dict):
    """Event dictionary; the browser runtime also provides prevent_default()."""
    def prevent_default(self): raise RuntimeError("Use the browser Pytml runtime")
    def stop_propagation(self): raise RuntimeError("Use the browser Pytml runtime")
    def stop_immediate_propagation(self): raise RuntimeError("Use the browser Pytml runtime")


class Element:  # pragma: no cover - browser implementation lives in pytml.js
    def __init__(self, obj): self._obj = obj
    @property
    def num(self): raise RuntimeError("Use the browser Pytml runtime")
    @property
    def disabled(self): raise RuntimeError("Use the browser Pytml runtime")
    @disabled.setter
    def disabled(self, value): raise RuntimeError("Use the browser Pytml runtime")
    def show(self): raise RuntimeError("Use the browser Pytml runtime")
    def hide(self): raise RuntimeError("Use the browser Pytml runtime")
    def toggle(self): raise RuntimeError("Use the browser Pytml runtime")
    def css(self, name, value=None): raise RuntimeError("Use the browser Pytml runtime")
    def click(self, callback=None, options=None): raise RuntimeError("Use the browser Pytml runtime")
    def input(self, callback=None, options=None): raise RuntimeError("Use the browser Pytml runtime")
    def change(self, callback=None, options=None): raise RuntimeError("Use the browser Pytml runtime")
    def keydown(self, callback=None, options=None): raise RuntimeError("Use the browser Pytml runtime")
    def keyup(self, callback=None, options=None): raise RuntimeError("Use the browser Pytml runtime")
    def submit(self, callback=None, prevent=True, options=None): raise RuntimeError("Use the browser Pytml runtime")


class Joystick(Element):
    pass


class Timer:
    def stop(self): raise RuntimeError("Use the browser Pytml runtime")


class SecureError(RuntimeError):
    pass


class SecureBridge:
    def __init__(self, endpoint, token=None, headers=None, credentials="same-origin", unwrap=True):
        self.endpoint = endpoint
        self.token = token
    async def send(self, data=None, action=None, **kwargs): raise RuntimeError("Use the browser Pytml runtime")
    async def receive(self, action=None, **params): raise RuntimeError("Use the browser Pytml runtime")
    async def call(self, action, **kwargs): raise RuntimeError("Use the browser Pytml runtime")


async def sleep(ms): raise RuntimeError("Use the browser Pytml runtime")
def element(target): raise RuntimeError("Use the browser Pytml runtime")
def get(target): return element(target)
def query(selector): return element(selector)
def query_all(selector): raise RuntimeError("Use the browser Pytml runtime")
def joystick(target): return element(target)
def timeout(callback, ms): raise RuntimeError("Use the browser Pytml runtime")
def interval(callback, ms): raise RuntimeError("Use the browser Pytml runtime")
def clear_timeout(timer_id): raise RuntimeError("Use the browser Pytml runtime")
def clear_interval(timer_id): raise RuntimeError("Use the browser Pytml runtime")
async def clipboard_copy(text): raise RuntimeError("Use the browser Pytml runtime")
async def clipboard_read(): raise RuntimeError("Use the browser Pytml runtime")
def alert(message): raise RuntimeError("Use the browser Pytml runtime")
def confirm(message): raise RuntimeError("Use the browser Pytml runtime")
def download(filename, content, mime='text/plain;charset=utf-8'): raise RuntimeError("Use the browser Pytml runtime")
def gamepads(): raise RuntimeError("Use the browser Pytml runtime")
def storage_get(key, fallback=None): raise RuntimeError("Use the browser Pytml runtime")
def storage_set(key, value): raise RuntimeError("Use the browser Pytml runtime")
def storage_remove(key): raise RuntimeError("Use the browser Pytml runtime")
def escape(text): raise RuntimeError("Use the browser Pytml runtime")
def on(target, event=None, callback=None, prevent=None): raise RuntimeError("Use the browser Pytml runtime")
def every(seconds, callback=None): raise RuntimeError("Use the browser Pytml runtime")
def after(seconds, callback=None): raise RuntimeError("Use the browser Pytml runtime")
async def ask(prompt=""): raise RuntimeError("Use the browser Pytml runtime")
def say(*args, to=None, sep=" "): raise RuntimeError("Use the browser Pytml runtime")
def save(key, value): raise RuntimeError("Use the browser Pytml runtime")
def load(key, default=None): raise RuntimeError("Use the browser Pytml runtime")
def forget(key): raise RuntimeError("Use the browser Pytml runtime")
async def fetch_text(url, headers=None, credentials="same-origin"): raise RuntimeError("Use the browser Pytml runtime")
async def fetch_json(url, headers=None, credentials="same-origin"): raise RuntimeError("Use the browser Pytml runtime")
async def post_json(url, data=None, headers=None, credentials="same-origin"): raise RuntimeError("Use the browser Pytml runtime")
def secure(endpoint, token=None, headers=None, credentials="same-origin", unwrap=True): raise RuntimeError("Use the browser Pytml runtime")
async def sealed(source_or_url, key=""): raise RuntimeError("Use the browser Pytml runtime")
async def secure_send(endpoint, data=None, action=None, **kwargs): raise RuntimeError("Use the browser Pytml runtime")
async def secure_receive(endpoint, action=None, **params): raise RuntimeError("Use the browser Pytml runtime")
async def secure_call(endpoint, action, **kwargs): raise RuntimeError("Use the browser Pytml runtime")
def on_error(callback=None): raise RuntimeError("Use the browser Pytml runtime")
async def read_file(target, binary=False): raise RuntimeError("Use the browser Pytml runtime")
def params(): raise RuntimeError("Use the browser Pytml runtime")
async def copy_text(text): raise RuntimeError("Use the browser Pytml runtime")
async def mount(*files): raise RuntimeError("Use the browser Pytml runtime")
async def install(*packages):
    import micropip
    for pkg in packages:
        await micropip.install(pkg)
    return list(packages)


class WorkerBridge:
    mode = "worker"
    is_worker = True
    def on(self, event_name, callback=None): raise RuntimeError("Use the browser Pytml runtime")
    async def send(self, data=None, action=None, **kwargs): raise RuntimeError("Use the browser Pytml runtime")
    async def receive(self, action=None, **query): raise RuntimeError("Use the browser Pytml runtime")
    async def call(self, action, **kwargs): raise RuntimeError("Use the browser Pytml runtime")
    def terminate(self): raise RuntimeError("Use the browser Pytml runtime")

