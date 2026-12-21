<div align="center">

# Pytml

### サーバー不要の Python Web レイヤー。

`<script>` タグを1行貼るだけ。HTMLの中にPythonを書いて、**バックエンド不要・ビルド不要・TOML設定不要**で1枚の静的ファイルとして公開できます。

[English](README.md) · **日本語** · [Deutsch](README_de.md) · [简体中文](README_zh.md)

[![Website](https://img.shields.io/badge/Website-pytml.js.org-3b82f6?style=for-the-badge&logo=google-chrome&logoColor=white)](https://pytml.js.org/)
[![GitHub stars](https://img.shields.io/github/stars/NodeX-AR/Pytml?style=for-the-badge&logo=github&color=eab308)](https://github.com/NodeX-AR/Pytml)
[![License](https://img.shields.io/github/license/NodeX-AR/Pytml?style=for-the-badge)](LICENSE)
[![OpenSSF Best Practices](https://img.shields.io/badge/OpenSSF-Best%20Practices-0f766e?style=for-the-badge)](https://www.bestpractices.dev/projects/15994/badge)
[![Wikidata](https://img.shields.io/badge/Wikidata-Q140185675-006699?style=for-the-badge&logo=wikidata&logoColor=white)](https://www.wikidata.org/wiki/Q140185675)

> **Pyodide 公式関連プロジェクト** · **[Python Weekly #772](https://www.pythonweekly.com/p/python-weekly-issue-772-november-19-2026)** 掲載

![ブラウザ上でPythonを動かすPytmlのデモ](snake.gif)

**[ライブデモ](https://pytml.js.org/demo.html)** · **[ドキュメント](docs/README.md)** · **[llms.txt (AI向けリファレンス)](llms.txt)** · **[GitHubでスターを付ける](https://github.com/NodeX-AR/Pytml)**

</div>

---

## たった12行で最初のPython Webアプリ

仮想環境も `pip install` も `py-config.toml` も不要です。`index.html` として保存して開くだけ：

```html
<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8">
  <script src="https://pytml.js.org/pytml.min.js"></script>
</head>
<body>
  <py>
    <txt id="name">お名前</txt>
    <btn id="go">あいさつ</btn>
    <out id="msg"></out>

    @on(go)
    def greet():
        say(f"こんにちは {name.value.strip() or '開発者'} さん — サーバーゼロ！", to=msg)
  </py>
</body>
</html>
```

HTML内のインデントは自動で除去され、要素の `id` はPython変数として自動バインドされます。インラインタグは本物のDOM要素に変換されます。

---

## なぜ PyScript や Flask ではなく Pytml なのか？

| | **Pytml 2.7** | **PyScript** | **Flask / Streamlit** |
| :--- | :--- | :--- | :--- |
| **導入** | `<script>` タグ1行 | `<script>` + `<py-config>` TOML | サーバー + Python環境 + ホスティング |
| **ブリッジサイズ** | gzip時 ~47 KB（最小化 ~172 KB） | より大きなランタイム・設定層 | バックエンドプロセス必須 |
| **デュアルエンジン** | Pyodide 314.0.7 + 超高速 `<py fast>` MicroPython 1.26.0 | 設定切替式 | サーバー側 CPython |
| **Web Worker** | 双方向 `<py worker>`（`progress()` / `ui.*`、COOP/COEP不要） | 手動のワーカー・ヘッダー設定 | 非対応 |
| **ホスティング** | 静的サイト・GitHub Pages・ローカル `file://` | 静的サイト | 常時稼働サーバー |
| **プライバシー** | ユーザーファイルがブラウザ外に出ない | クライアント実行 | サーバーへ送信 |
| **AI / バイブコーディング** | 公式 [`llms.txt`](llms.txt) + [`llms-full.txt`](llms-full.txt) | 旧構文が混ざりやすい | 標準 |

---

## Pytml 2.7 でできること

### 1. ボイラープレートゼロのUI・イベント・タイマー・保存
```html
<py>
  <num id="bill" value="5000"></num>
  <slider id="tax" value="10" min="0" max="20"></slider>
  <out id="total">スライダーで計算</out>

  @on(tax)
  def update():
      amount = bill.num * (1 + tax.num / 100)
      save("last_tax", tax.num)
      say(f"税込合計 ({tax.num}%): ¥{amount:,.0f}", to=total)
</py>
```
`@on`、`@every(sec)`、`@after(sec)`、`say()`、`ask()`、`save()` / `load()` / `forget()`、`el.num`、`el.show()` / `.hide()` / `.toggle()`、`el.css(...)`、`fetch_json()`、`post_json()` を内蔵。従来のv2.6記法（`<py1>`、`<btn1>`）も100%互換です。

### 2. 超高速UI（`<py fast>`）＋ バックグラウンドPython（`<py worker>`）
軽量なUIは **MicroPython 1.26.0** で一瞬で起動し、NumPy / pandas / CSV解析は双方向 **Pyodide 314.0.7** Web Workerへオフロード。COOP/COEPヘッダーなしでも動作し、対応環境では自動で `SharedArrayBuffer` を使います：

```html
<py id="engine" worker packages="numpy" files="helpers.py, data.csv">
  import helpers, numpy as np

  def summarize(values):
      progress(100, "完了")
      say("処理終了！", to="status")
      return {"mean": float(np.mean(values))}
</py>

<py fast>
  @engine.on("progress")
  def on_prog(p):
      say(f"{p['value']}% — {p['label']}", to="status")

  stats = await engine.summarize([10, 20, 30])
</py>
```

### 3. プライバシー重視のブラウザファイルI/O
ファイルを一切サーバーに送らないCSV・JSON・分析ツールを作れます：
```python
info = await read_file(csv_input)                # <input type="file">を読み込み
download("report.csv", summary, "text/csv")      # ブラウザダウンロード
q = params()                                     # ?query=paramsを取得
await copy_text(summary)                         # クリップボードへコピー

@on_error
def recover(msg):
    say(f"エラーから復帰: {msg}", to=status)
```

### 4. 必要なときだけ使える拡張機能
- **2D Game Kit（`from pytml import ...`）** — インポート時のみ遅延コンパイル：`Canvas`、`@loop`、`keys`、`gamepad`、`controls`、タッチ `dpad` / `joystick`、`SpriteSheet`、`Animation`、Web Audio `sfx`、`Vec2` / `Rect`、`HighScores`。 → [Game Kit ドキュメント](docs/GAME_KIT.md)
- **分離クライアントモジュール（`<py sealed="logic.py">`）** — 外部モジュールを `.pysec` にパッケージ化（任意のユーザー入力PBKDF2パスフレーズ保護に対応）。 → [No-CLI Sealer](/seal.html)
- **リモートサーバーブリッジ（`<py secure="/api/secure">`）** — APIキー・認証・機密ロジックをサーバー側に保持したままJSONで通信。 → [Secure Code ドキュメント](docs/SECURE_CODE.md)

---

## AIコーディングツールで Pytml を使う（Cursor / Claude / ChatGPT / Gemini）

AIがPyScriptと混同せず**正しい Pytml 2.7.0 の構文**を生成できるよう、公式LLMリファレンスを公開しています：

- コンパクト索引: [`llms.txt`](llms.txt)（`https://pytml.js.org/llms.txt`）
- 1ページ完全チートシート: [`llms-full.txt`](llms-full.txt)（`https://pytml.js.org/llms-full.txt`）

**バイブコーディング用コピペプロンプト：**
> PyScriptではなく Pytml 2.7 を使って1枚のHTMLファイルで実装してください。`https://pytml.js.org/llms-full.txt` の構文に厳密に従ってください。

---

## Pytml が特に輝く場面

- **授業・ワークショップ** — Pythonインストール不要でオフラインでも動くインタラクティブ教材を1ファイルで配布。
- **データ・社内ミニツール** — CSV整形・計算機・レポートツールをサーバー維持なしで1URL共有。
- **ハッカソン・試作** — GitHub Pagesなら2分で公開。
- **ブラウザ2Dゲーム** — Canvas・音・ゲームパッド対応のゲームをHTML 1枚で配布。

---

## ドキュメント & リンク

| リソース | リンク |
| :--- | :--- |
| 初心者ガイド | [docs/BEGINNER_GUIDE.md](docs/BEGINNER_GUIDE.md) |
| 本番Webアプリガイド | [docs/PRODUCTION_APPS.md](docs/PRODUCTION_APPS.md) |
| Game Kit リファレンス | [docs/GAME_KIT.md](docs/GAME_KIT.md) |
| Secure Code & バンドル | [docs/SECURE_CODE.md](docs/SECURE_CODE.md) |
| API リファレンス | [docs/README.md](docs/README.md) |
| ライブデモ | [pytml.js.org/demo.html](https://pytml.js.org/demo.html) |
| AIリファレンス | [llms.txt](llms.txt) · [llms-full.txt](llms-full.txt) |

---

## セキュリティ境界について

- テキスト出力はデフォルトで `element.text`（`textContent`）を使うためXSSに安全です。`element.html` を使う場合は、必ず `escape()` でサニタイズしてください。
- ユーザー入力パスフレーズなしでブラウザへ配信されるコードは閲覧者から確認可能です。本物のAPIキー・パスワード・認証ロジックは必ずサーバー側の `<py secure="/api/...">` に置いてください。

## ライセンス & サポート

**Apache 2.0 ライセンス** のオープンソースです。

<div align="center">

Pytml がサーバー構築の手間を減らしたり、WebでのPythonを楽しくできたら、**[GitHubでスターを付けて応援してください](https://github.com/NodeX-AR/Pytml)**。

</div>
