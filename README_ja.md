# PYTML - ブラウザで動くPython

[![Wikidata](https://img.shields.io/badge/Wikidata-Q140185675-006699?logo=wikidata&logoColor=white)](https://www.wikidata.org/wiki/Q140185675)
[![Website](https://img.shields.io/badge/🌐%20Website-pytml.js.org-3b82f6?style=for-the-badge&logo=google-chrome&logoColor=white)](https://pytml.js.org/)
[![GitHub stars](https://img.shields.io/badge/⭐%20Star%20on%20GitHub-yellow?style=for-the-badge&logo=github&logoColor=black)](https://github.com/NodeX-AR/Pytml)
[![License](https://img.shields.io/github/license/NodeX-AR/Pytml)](https://github.com/NodeX-AR/Pytml/blob/main/LICENSE)
[![GitHub issues](https://img.shields.io/github/issues/NodeX-AR/Pytml)](https://github.com/NodeX-AR/Pytml/issues)
[![GitHub last commit](https://img.shields.io/github/last-commit/NodeX-AR/Pytml)](https://github.com/NodeX-AR/Pytml/commits/main)
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/15994/badge)](https://www.bestpractices.dev/projects/15994)

---
[English (英語)](README.md) | 日本語 | [Deutsch (ドイツ語)](README_de.md) | [简体中文 (中国語)](README_zh.md)
---
# Pytml 実践デモ

![Demo](snake.gif)
---

**設定不要でブラウザ上でPythonを実行 ― サーバーは不要、scriptタグ1行だけです。**

Pytml 2.7は、**Pyodide 314.0.7** と **MicroPython 1.26.0** の両エンジンに対応した軽量JavaScriptブリッジ（VFSマウント・双方向Web Worker・パッケージ管理・Game Kit込みでgzip時 ~47 KB / 最小化時 ~172 KB）です。3行の初心者デモから実運用のクライアントWebアプリまで、`<py fast>` による超高速起動、`files="..."` / `await mount(...)` によるマルチファイルVFS、双方向 `<py worker>`（ライブUI・`progress()`・自動 `SharedArrayBuffer`）、宣言的 `packages="..."`、`read_file()`/`download()`、`@on`、`@on_error`、`<py sealed>` / `<py secure>` を設定不要でそのまま使えます。
Pytml 2.7は **v2.6のすべてのAPIと100%互換性** があり、遅延コンパイル式のGame Kit（`pytml.game`）も内蔵しています。

> **Pyodide公式の関連プロジェクトです。サポートしてくださったPyodideチームに感謝します。**  
> **Featured in [Python Weekly Issue 772](https://www.pythonweekly.com/p/python-weekly-issue-772-november-19-2026)!**

---

## クイックスタート

HTMLに次の1行を追加します。

```html
<script src="https://pytml.vercel.app/pytml.js"></script>
```

あとはシンプルなPythonを書くだけです。

```html
<py>
  <txt id="name">お名前</txt>
  <btn id="go">あいさつ</btn>
  <out id="msg"></out>

  @on(go)
  def greet():
      say(f"こんにちは、{name.value}さん！", to=msg)
</py>
```

## Pytml 2.7.0 の新機能

### 1. よりシンプルな初心者向け構文（v2.6構文も完全維持）
- **イベントデコレータ**: `@on(btn)`、`@on(input_el)`、`@on(form)`、`@btn.click`（引数なし・引数ありの両方に対応）。
- **名前付きインラインタグ**: `<btn id="...">`、`<txt id="...">`、`<num id="...">`、`<slider id="...">`、`<out id="...">`、`<box id="...">`（従来の `<btn1>`、`<input1>`、`<txt1>` もそのまま利用可能）。
- **秒単位タイマー**: `@every(1)`、`@after(2.5)` と `.stop()`。
- **便利ヘルパー**: `el.num`、`el.show()`、`el.hide()`、`el.toggle()`、`el.css(...)`、`say(..., to=...)`、`ask()`、`save()` / `load()` / `forget()`、`fetch_json()`、`post_json()`。
- **自動デデント**: HTML内でインデントされた `<py>` ブロックも `IndentationError` なしで実行できます。

詳しくは [docs/BEGINNER_GUIDE.md](docs/BEGINNER_GUIDE.md) をご覧ください。

### 2. セキュアコード & サーバーレス封印バンドル
外部のPythonコードのソースを開示せずに、ページとデータや値を送受信できます。

- **封印Pythonモジュール（`<py sealed="logic.py">`）**: クライアント用モジュールを隔離し、生の `.py` ファイルの直接配信を防ぎます。Vercel/Node環境では `/api/seal` が直接の `/logic.py` 取得を `403` で遮断し、GitHub Pages / Netlify（Git連携）ではプッシュ時に平文削除・バンドル化が行われ、ドラッグ＆ドロップ型の静的ホスティングには [**No-CLI Browser Sealer**](/seal.html)（または `npm run seal -- page.html --strip`）が利用できます:
  ```html
  <py id="logic" sealed="logic.py"></py>
  <py>
    res = await logic.format_greeting("Ada")
    print(res)
  </py>
  ```
- **リモートエンドポイントモード（`<py secure="...">`）**: 本番の認証処理やAPIキー・機密ロジックをサーバー側に保持し、JSONの値だけを送受信します。
  ```html
  <py id="vault" secure="/api/secure"></py>
  <py>
    res = await vault.verify_promo(code="PYTML27")
  </py>
  ```
  *(セキュリティ境界: パスワード・認証チェック・APIキーをパスフレーズなしのクライアントバンドルに置かないでください。必ず `<py secure="...">` のサーバー側エンドポイント、またはユーザーが入力するPBKDF2パスフレーズを使用してください。)*

詳しくは [docs/SECURE_CODE.md](docs/SECURE_CODE.md) をご覧ください。

## 従来の番号付きUI・パッケージ・ローカルファイル

`<py1>`、`<btn1>`、`micropip`（NumPy / pandas / Matplotlib）、`<py isolated>`、および `file://` のローカルHTML実行もこれまで通りすべて動作します。

## 機能

- 設定不要 ― scriptタグ1つだけ（`py-config` TOMLファイル不要）
- デュアルエンジン対応: フル **Pyodide 314.0.7** + 超高速 **MicroPython（`<py fast>`）**
- `files="..."` や `await mount(...)` によるマルチファイルVFSマウント
- 双方向 `<py worker>`（COOP/COEPヘッダー不要のライブUI/`progress()` + 自動 `SharedArrayBuffer` 対応）
- 初心者向けの `@on`、`@every`、`say()`、`ask()`、`save()`/`load()`
- 番号付き・名前付きのインラインUIコントロール
- サーバーレス暗号化 `.pysec` バンドル（`<py sealed="...">`）& リモートセキュアブリッジ（`<py secure="...">`）
- Game Kit（`pytml.game`）によるCanvas・サウンド・ゲームパッド対応
- `packages="..."`、`await install(...)`、`micropip` による科学計算パッケージ対応

## リンク

公式サイト → https://pytml.js.org/

デモ → https://pytml.js.org/demo.html

GitHub → https://github.com/NodeX-AR/Pytml

## ライセンス

PytmlはApache 2.0ライセンスのオープンソースです。

## セキュリティに関する注意

Pytmlはデフォルトで `element.text`（`textContent` API）を使用し、XSSに対して安全です。`element.html` を使う場合は、`pytml.escape()` で入力をサニタイズしてください。
