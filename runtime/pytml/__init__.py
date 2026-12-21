"""Pytml 2.7 browser helpers.

The CDN runtime injects an equivalent in-memory module before user code runs.
"""
from .ui import (
    Event, Element, Joystick, Timer, SecureError, SecureBridge, WorkerBridge,
    element, get, query, query_all, joystick, sleep, timeout,
    interval, clear_timeout, clear_interval, clipboard_copy, clipboard_read,
    alert, confirm, download, gamepads, storage_get, storage_set, storage_remove,
    escape, install, mount, read_file, params, copy_text, on_error,
    on, every, after, ask, say, save, load, forget,
    fetch_text, fetch_json, post_json,
    secure, sealed, secure_send, secure_receive, secure_call,
    version, pyodide_version,
)
