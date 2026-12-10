# PYTML – Python im Browser

[![Wikidata](https://img.shields.io/badge/Wikidata-Q140185675-006699?logo=wikidata&logoColor=white)](https://www.wikidata.org/wiki/Q140185675)
[![Website](https://img.shields.io/badge/🌐%20Website-pytml.js.org-3b82f6?style=for-the-badge&logo=google-chrome&logoColor=white)](https://pytml.js.org/)
[![GitHub stars](https://img.shields.io/badge/⭐%20Star%20on%20GitHub-yellow?style=for-the-badge&logo=github&logoColor=black)](https://github.com/NodeX-AR/Pytml)
[![License](https://img.shields.io/github/license/NodeX-AR/Pytml)](https://github.com/NodeX-AR/Pytml/blob/main/LICENSE)
[![GitHub issues](https://img.shields.io/github/issues/NodeX-AR/Pytml)](https://github.com/NodeX-AR/Pytml/issues)
[![GitHub last commit](https://img.shields.io/github/last-commit/NodeX-AR/Pytml)](https://github.com/NodeX-AR/Pytml/commits/main)
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/15994/badge)](https://www.bestpractices.dev/projects/15994)

---
[English (Englisch)](README.md) | [日本語 (japanisch)](README_ja.md) | Deutsch | [简体中文 (chinesisch)](README_zh.md)
---
# Pytml – Praxisbeispiel

![Demo](snake.gif)
---

**Python im Browser ausführen – ohne Konfiguration, ohne Server, nur ein Script-Tag.**

Pytml 2.7 ist eine kompakte JavaScript-Brücke (~47 KB gzip / ~172 KB minimiert inkl. Dual-Engine Pyodide + MicroPython, VFS-Mounting, bidirektionalen Web Workers, Paket-Loader und Game Kit) auf Basis von **Pyodide 314.0.7** und **MicroPython 1.26.0**. Es skaliert nahtlos von 3-Zeilen-Demos bis zu produktiven Web-Apps: Ereignisse mit `@on`, Blitzstart per `<py fast>`, Hintergrund-Threads via `<py worker>` mit Live-UI/`progress()` & optionalem `SharedArrayBuffer`, Multi-File-VFS via `files="..."`/`mount()`, Pakete per `packages="..."`, `read_file()`/`download()` sowie `<py sealed>` und `<py secure>`.
Pytml 2.7 bleibt **zu 100 % abwärtskompatibel** zu allen 2.6-APIs und enthält das lazy geladene Game Kit (`pytml.game`).

> **Offizielles Pyodide-Related-Project. Vielen Dank an das Pyodide-Team für die Unterstützung!**  
> **Vorgestellt in [Python Weekly Ausgabe 772](https://www.pythonweekly.com/p/python-weekly-issue-772-november-19-2026)!**

---

## Schnellstart

Fügen Sie Ihrem HTML eine einzige Zeile hinzu:

```html
<script src="https://pytml.vercel.app/pytml.js"></script>
```

Schreiben Sie dann einsteigerfreundliches Python:

```html
<py>
  <txt id="name">Ihr Name</txt>
  <btn id="go">Grüßen</btn>
  <out id="msg"></out>

  @on(go)
  def greet():
      say(f"Hallo {name.value}!", to=msg)
</py>
```

## Neu in Pytml 2.7.0

### 1. Einfachere Einsteiger-Syntax (volle 2.6-Kompatibilität)
- **Event-Dekoratoren**: `@on(btn)`, `@on(input_el)`, `@on(form)` oder `@btn.click` — funktioniert mit 0 oder 1 Argument.
- **Benannte Inline-Tags**: `<btn id="...">`, `<txt id="...">`, `<num id="...">`, `<slider id="...">`, `<out id="...">`, `<box id="...">` zusätzlich zu `<btn1>`, `<input1>`, `<txt1>`.
- **Timer in Sekunden**: `@every(1)` und `@after(2.5)` mit `.stop()`.
- **Praktische Helfer**: `el.num`, `el.show()`, `el.hide()`, `el.toggle()`, `el.css(...)`, `say(..., to=...)`, `ask()`, `save()` / `load()` / `forget()`, `fetch_json()`, `post_json()`.
- **Auto-Dedent**: Eingerückte `<py>`-Blöcke im HTML werden automatisch bereinigt.

Siehe [docs/BEGINNER_GUIDE.md](docs/BEGINNER_GUIDE.md).

### 2. Sicherer Code & serverlose versiegelte Bundles
Tauschen Sie Daten und Werte mit externer Python-Logik aus, ohne deren Quelltext im Browser offenzulegen:

- **Versiegelte Python-Module (`<py sealed="login.py">`)**: Verweisen Sie im HTML direkt auf eine normale `.py`-Datei. Auf Vercel/Node blockiert `/api/seal` direkte `/login.py`-Downloads (`403`) und verschlüsselt den Code beim Abruf auf dem Server; auf GitHub Pages/Netlify-Git verschlüsseln Auto-Seal-Workflows beim Push; für reine Drag-and-Drop-ZIP-Hosts verpacken Sie die Dateien einmalig im [**No-CLI Browser Sealer**](/seal.html) (oder per `npm run seal -- page.html --strip`):
  ```html
  <py id="auth" sealed="login.py"></py>
  <py>
    res = await auth.verify_login("demo", "pytml27")
    print(res)
  </py>
  ```
- **Remote-Endpunkt (`<py secure="...">`)**: Hält echte API-Keys und Server-Logik komplett vom Browser fern und tauscht nur JSON-Werte aus:
  ```html
  <py id="vault" secure="/api/secure"></py>
  <py>
    res = await vault.verify_promo(code="PYTML27")
  </py>
  ```
  *(Hinweis: Für echte geheime API-Keys verwenden Sie immer `<py secure="...">` mit einem Serverless-/Backend-Endpunkt, da direkte Browser-Anfragen an Drittanbieter-APIs Header im Netzwerk-Tab anzeigen.)*

Siehe [docs/SECURE_CODE.md](docs/SECURE_CODE.md).

## Klassische nummerierte UI-Tags & HTML-IDs

```html
<py1>

<btn1>1</btn1>
<btn2>2</btn2>
<txt1>

def show(e):
    print("You clicked a button")

btn1.on("click", show)

</py1>
```

## Pakete & lokale Dateien

`micropip` (NumPy, pandas, Matplotlib), mehrere Programme (`<py1>`, `<py2>`, `<py isolated>`) und lokale `file://`-Dateien funktionieren wie gewohnt (siehe `local-file-test.html`).

## Funktionen

- Keine Konfiguration – nur ein Script-Tag (keine `py-config`-TOML-Datei)
- Dual-Engine: Vollständiges **Pyodide 314.0.7** + blitzschnelles **MicroPython (`<py fast>`)**
- Multi-File-VFS über `files="..."` oder `await mount(...)`
- Bidirektionale `<py worker>`-Threads (Live-UI/`progress()` ohne COOP/COEP-Header + automatisches `SharedArrayBuffer`)
- Einsteigerfreundliches `@on`, `@every`, `say()`, `ask()`, `save()`/`load()`
- Nummerierte und benannte Inline-UI-Steuerelemente
- Serverlose versiegelte `.pysec`-Bundles (`<py sealed="...">`) & Remote-Secure-Bridge (`<py secure="...">`)
- Game Kit (`pytml.game`) für Canvas, Sound, Gamepad und Highscores
- Deklarative Paketunterstützung über `packages="..."`, `await install(...)` und `micropip`

## Links

Offizielle Website → https://pytml.js.org/

Demos → https://pytml.js.org/demo.html

GitHub → https://github.com/NodeX-AR/Pytml

## Lizenz

Pytml ist Open Source unter der Apache-2.0-Lizenz.

## Sicherheitshinweis

Pytml verwendet standardmäßig `element.text` (`textContent`, sicher gegen XSS). Bei Verwendung von `element.html` bereinigen Sie Eingaben zuvor mit `pytml.escape()`.
