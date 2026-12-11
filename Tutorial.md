# How to use Pytml 2.7?

Pytml lets you run Python directly in HTML with one script tag — no server required.

## 1. Start

```html
<script src="https://pytml.vercel.app/pytml.js"></script>
```

## 2. Write Simple Python

```html
<py>
  <txt id="name">Your name</txt>
  <btn id="go">Say Hello</btn>
  <out id="result"></out>

  @on(go)
  def greet():
      say(f"Hello, {name.value}!", to=result)
</py>
```

## 3. Numbers, Timers & Storage

```html
<py>
  <num id="qty" value="2"></num>
  <out id="clock">0s</out>

  ticks = 0
  @every(1)
  def count():
      global ticks
      ticks += 1
      say(f"{ticks}s (qty={qty.num})", to=clock)

  save("visits", load("visits", 0) + 1)
</py>
```

## 4. Classic Numbered Controls (still 100% supported)

```html
<py1>
<btn1>1</btn1>
<btn2>2</btn2>

def press(e):
    print("Clicked!")

btn1.on("click", press)
</py1>
```

## 5. Secure & Sealed External Python

- **Zero-server static bundle**: `node tools/seal.mjs logic.py logic.pysec`, then `<py id="vault" sealed="logic.pysec"></py>` and `res = await vault.check(x=1)` — no `.py` file is disclosed.
- **Remote endpoint (for real API keys)**: `<py id="vault" secure="/api/secure"></py>` keeps secret keys and Python logic strictly on the server while exchanging JSON values.

## 6. Multiple Programs & Local Files

`py1`, `py2`, and higher numbers are program identifiers. Repeating the same identifier shares that program's state. Add `isolated` (`<py isolated>`) to isolate a block's variables.

Inline `<py>` and `<pyN>` programs work directly on `file://` (`local-file-test.html`). See `demo.html`, `docs/BEGINNER_GUIDE.md`, and `docs/SECURE_CODE.md` for full guides.
