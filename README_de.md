<div align="center">

# Pytml

### Die serverlose Python-Web-Schicht.

Ein `<script>`-Tag einbinden. Python direkt in HTML schreiben. Eine einzelne statische Datei ausliefern — **ohne Backend, ohne Build-Schritt, ohne TOML-Konfiguration.**

[English](README.md) · [日本語](README_ja.md) · **Deutsch** · [简体中文](README_zh.md)

[![Website](https://img.shields.io/badge/Website-pytml.js.org-3b82f6?style=for-the-badge&logo=google-chrome&logoColor=white)](https://pytml.js.org/)
[![GitHub stars](https://img.shields.io/github/stars/NodeX-AR/Pytml?style=for-the-badge&logo=github&color=eab308)](https://github.com/NodeX-AR/Pytml)
[![License](https://img.shields.io/github/license/NodeX-AR/Pytml?style=for-the-badge)](LICENSE)
[![OpenSSF Best Practices](https://img.shields.io/badge/OpenSSF-Best%20Practices-0f766e?style=for-the-badge)](https://www.bestpractices.dev/projects/15994/badge)
[![Wikidata](https://img.shields.io/badge/Wikidata-Q140185675-006699?style=for-the-badge&logo=wikidata&logoColor=white)](https://www.wikidata.org/wiki/Q140185675)

> Offizielles **Pyodide-Related-Project** · Vorgestellt in **[Python Weekly #772](https://www.pythonweekly.com/p/python-weekly-issue-772-november-19-2026)**

![Pytml führt Python im Browser aus](snake.gif)

**[Live-Demos](https://pytml.js.org/demo.html)** · **[Doku](docs/README.md)** · **[llms.txt (KI-Referenz)](llms.txt)** · **[Stern auf GitHub geben](https://github.com/NodeX-AR/Pytml)**

</div>

---

## Deine erste Python-Web-App in 12 Zeilen

Kein `venv`. Kein `pip install`. Keine `py-config.toml`. Einfach als `index.html` speichern und öffnen:

```html
<!DOCTYPE html>
<html lang="de">
<head>
  <meta charset="UTF-8">
  <script src="https://pytml.js.org/pytml.min.js"></script>
</head>
<body>
  <py>
    <txt id="name">Dein Name</txt>
    <btn id="go">Grüßen</btn>
    <out id="msg"></out>

    @on(go)
    def greet():
        say(f"Hallo {name.value.strip() or 'Dev'} — ganz ohne Server!", to=msg)
  </py>
</body>
</html>
```

Fertig. Eingerückter Code in HTML wird automatisch bereinigt, HTML-IDs werden als Python-Variablen gebunden und Inline-Tags rendern echte DOM-Elemente.

---

## Warum Pytml statt PyScript oder Flask?

| | **Pytml 2.7** | **PyScript** | **Flask / Streamlit** |
| :--- | :--- | :--- | :--- |
| **Einrichtung** | 1 `<script>`-Tag | `<script>` + `<py-config>`-TOML | Server + Python-Umgebung + Hosting |
| **Bridge-Größe** | ~47 KB gzip (~172 KB min) | Größere Runtime-/Konfig-Schicht | Benötigt Backend-Prozess |
| **Dual-Engines** | Pyodide 314.0.8 + blitzschnelles `<py fast>` MicroPython 1.26.0 | Konfigurierbare Runtimes | Server-CPython |
| **Web Workers** | Bidirektionales `<py worker>` mit `progress()` & `ui.*` (ohne COOP/COEP) | Manuelle Worker-/Header-Einrichtung | Nicht anwendbar |
| **Hosting** | Jeder statische Host, GitHub Pages oder lokal `file://` | Statischer Host | Laufender Server |
| **Datenschutz** | Benutzerdateien verlassen den Browser nicht | Clientseitig | Upload auf Server |
| **KI / Vibe Coding** | Offizielles [`llms.txt`](llms.txt) + [`llms-full.txt`](llms-full.txt) | Oft veraltete 2022-Syntax | Standard |

---

## Was du mit Pytml 2.7 bauen kannst

### 1. Einsteigerfreundliche UI, Events, Timer & Speicher
```html
<py>
  <num id="bill" value="50"></num>
  <slider id="tip" value="18" min="0" max="35"></slider>
  <out id="total">Regler bewegen</out>

  @on(tip)
  def update():
      amount = bill.num * (1 + tip.num / 100)
      save("last_tip", tip.num)
      say(f"Gesamt mit {tip.num}% Trinkgeld: {amount:.2f} €", to=total)
</py>
```
Mit `@on`, `@every(sec)`, `@after(sec)`, `say()`, `ask()`, `save()` / `load()` / `forget()`, `el.num`, `el.show()` / `.hide()` / `.toggle()`, `el.css(...)`, `fetch_json()` und `post_json()`. Klassische v2.6-Tags (`<py1>`, `<btn1>`) bleiben zu 100 % kompatibel.

### 2. Blitzstart-UI (`<py fast>`) + Hintergrund-Python (`<py worker>`)
Leichte UIs starten in Sekundenbruchteilen mit **MicroPython 1.26.0**, während NumPy, pandas oder CSV-Analysen im bidirektionalen **Pyodide-314.0.8**-Web-Worker laufen — ganz ohne COOP/COEP-Header (mit automatischem `SharedArrayBuffer`-Upgrade):

```html
<py id="engine" worker packages="numpy" files="helpers.py, data.csv">
  import helpers, numpy as np

  def summarize(values):
      progress(100, "Fertig")
      say("Erledigt!", to="status")
      return {"mean": float(np.mean(values))}
</py>

<py fast>
  @engine.on("progress")
  def on_prog(p):
      say(f"{p['value']}% — {p['label']}", to="status")

  stats = await engine.summarize([10, 20, 30])
</py>
```

### 3. Datenschutzfreundliches Browser-Datei-I/O
Clientseitige CSV-, JSON- und Analyse-Tools, bei denen keine Datei einen Server berührt:
```python
info = await read_file(csv_input)                # liest <input type="file">
download("bericht.csv", summary, "text/csv")     # startet Browser-Download
q = params()                                     # liest ?query=params
await copy_text(summary)                         # kopiert in Zwischenablage

@on_error
def recover(msg):
    say(f"Fehler abgefangen: {msg}", to=status)
```

### 4. Optionale Erweiterungen bei Bedarf
- **2D Game Kit (`from pytml import ...`)** — wird erst bei Import kompiliert: `Canvas`, `@loop`, `keys`, `gamepad`, `controls`, Touch-`dpad` / `joystick`, `SpriteSheet`, `Animation`, Web-Audio-`sfx`, `Vec2` / `Rect` und `HighScores`. → [Game-Kit-Doku](docs/GAME_KIT.md)
- **Isolierte Client-Module (`<py sealed="logic.py">`)** — kapselt Hilfsmodule als `.pysec`-Bundles (optional mit Benutzer-PBKDF2-Passphrase). → [No-CLI Sealer](/seal.html)
- **Remote-Server-Bridge (`<py secure="/api/secure">`)** — hält API-Keys, Logins und Geheimnisse per JSON-Aufruf strikt auf dem Server. → [Secure-Code-Doku](docs/SECURE_CODE.md)

---

## Pytml mit KI-Coding-Tools nutzen (Cursor, Claude, ChatGPT, Gemini)

Pytml bringt eine offizielle LLM-Referenz mit, damit KI-Assistenten **gültige Pytml-2.7.2-Syntax** erzeugen statt sie mit PyScript zu verwechseln:

- Kompakter Index: [`llms.txt`](llms.txt) (`https://pytml.js.org/llms.txt`)
- Vollständiges Single-Page-Cheatsheet: [`llms-full.txt`](llms-full.txt) (`https://pytml.js.org/llms-full.txt`)

**Prompt zum Kopieren:**
> Erstelle dies als einzelne HTML-Datei mit Pytml 2.7 (nicht PyScript). Halte dich strikt an `https://pytml.js.org/llms-full.txt`.

---

## Wo Pytml glänzt

- **Schulen & Unis** — ein interaktives `.html`-Arbeitsblatt verteilen, das ohne Installation offline läuft.
- **Daten- & interne Tools** — CSV-Bereiniger, Rechner und Reports als einen statischen Link teilen.
- **Hackathons & Prototypen** — in 2 Minuten live auf GitHub Pages.
- **Browser-Spiele** — Canvas, Sound und Gamepad in einer einzigen HTML-Datei.

---

## Dokumentation & Links

| Ressource | Link |
| :--- | :--- |
| Einsteiger-Guide | [docs/BEGINNER_GUIDE.md](docs/BEGINNER_GUIDE.md) |
| Produktive Web-Apps | [docs/PRODUCTION_APPS.md](docs/PRODUCTION_APPS.md) |
| Game-Kit-Referenz | [docs/GAME_KIT.md](docs/GAME_KIT.md) |
| Secure Code & Bundling | [docs/SECURE_CODE.md](docs/SECURE_CODE.md) |
| API-Referenz | [docs/README.md](docs/README.md) |
| Live-Demos | [pytml.js.org/demo.html](https://pytml.js.org/demo.html) |
| KI-Referenz | [llms.txt](llms.txt) · [llms-full.txt](llms-full.txt) |

---

## Sicherheitshinweis

- Standardmäßig nutzt Pytml `element.text` (`textContent`, sicher gegen XSS). Bei `element.html` nicht vertrauenswürdige Eingaben zuerst mit `escape()` bereinigen.
- Alles, was ohne Benutzer-Passphrase an den Browser gesendet wird, ist grundsätzlich einsehbar. Echte API-Keys, Passwörter und Authentifizierung gehören immer hinter `<py secure="/api/...">` auf einen Server.

## Lizenz & Unterstützung

Open Source unter der **Apache-2.0-Lizenz**.

<div align="center">

Wenn dir Pytml einen Server erspart oder Python im Web wieder Spaß gemacht hat, **[gib dem Projekt einen Stern auf GitHub](https://github.com/NodeX-AR/Pytml)**.

</div>
