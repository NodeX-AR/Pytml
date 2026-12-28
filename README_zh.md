<div align="center">

# Pytml

### 零服务器的 Python Web 层。

只需引入一个 `<script>` 标签，在 HTML 中直接写 Python，打包成一个静态文件即可上线——**无需后端、无需构建步骤、无需 TOML 配置。**

[English](README.md) · [日本語](README_ja.md) · [Deutsch](README_de.md) · **简体中文**

[![Website](https://img.shields.io/badge/Website-pytml.js.org-3b82f6?style=for-the-badge&logo=google-chrome&logoColor=white)](https://pytml.js.org/)
[![GitHub stars](https://img.shields.io/github/stars/NodeX-AR/Pytml?style=for-the-badge&logo=github&color=eab308)](https://github.com/NodeX-AR/Pytml)
[![License](https://img.shields.io/github/license/NodeX-AR/Pytml?style=for-the-badge)](LICENSE)
[![OpenSSF Best Practices](https://img.shields.io/badge/OpenSSF-Best%20Practices-0f766e?style=for-the-badge)](https://www.bestpractices.dev/projects/15994/badge)
[![Wikidata](https://img.shields.io/badge/Wikidata-Q140185675-006699?style=for-the-badge&logo=wikidata&logoColor=white)](https://www.wikidata.org/wiki/Q140185675)

> **Pyodide 官方相关项目** · 收录于 **[Python 周刊 #772](https://www.pythonweekly.com/p/python-weekly-issue-772-november-19-2026)**

![Pytml 在浏览器中运行 Python](snake.gif)

**[在线演示](https://pytml.js.org/demo.html)** · **[文档](docs/README.md)** · **[llms.txt（AI 速查表）](llms.txt)** · **[点个 Star 支持](https://github.com/NodeX-AR/Pytml)**

</div>

---

## 12 行写出你的第一个 Python 网页应用

不用建虚拟环境，不用 `pip install`，不用写 `py-config.toml`。保存为 `index.html` 双击即可运行：

```html
<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <script src="https://pytml.js.org/pytml.min.js"></script>
</head>
<body>
  <py>
    <txt id="name">你的名字</txt>
    <btn id="go">打招呼</btn>
    <out id="msg"></out>

    @on(go)
    def greet():
        say(f"你好，{name.value.strip() or '开发者'} —— 零服务器！", to=msg)
  </py>
</body>
</html>
```

HTML 里的缩进会自动去缩进，元素的 `id` 会自动绑定为 Python 变量，内联标签会自动渲染成真实 DOM 元素。

---

## 为什么选 Pytml，而不是 PyScript 或 Flask？

| | **Pytml 2.7** | **PyScript** | **Flask / Streamlit** |
| :--- | :--- | :--- | :--- |
| **接入方式** | 1 个 `<script>` 标签 | `<script>` + `<py-config>` TOML | 服务器 + Python 环境 + 托管 |
| **桥接体积** | gzip 约 ~47 KB（压缩版 ~172 KB） | 更大的运行时与配置层 | 需要常驻后端进程 |
| **双引擎** | Pyodide 314.0.8 + 秒开级 `<py fast>` MicroPython 1.26.0 | 可配置运行时 | 服务端 CPython |
| **Web Worker** | 双向 `<py worker>`（自带 `progress()` 与 `ui.*`，无需 COOP/COEP） | 需手动配置 Worker 与响应头 | 不适用 |
| **部署方式** | 任意静态托管、GitHub Pages 或本地 `file://` | 静态托管 | 付费/常驻服务器 |
| **数据隐私** | 用户文件永不离开浏览器 | 客户端运行 | 需上传至服务器 |
| **AI / Vibe Coding** | 官方 [`llms.txt`](llms.txt) + [`llms-full.txt`](llms-full.txt) | 容易混入旧版语法 | 常规 |

---

## 用 Pytml 2.7 可以做什么

### 1. 零样板 UI、事件、定时器与本地存储
```html
<py>
  <num id="bill" value="100"></num>
  <slider id="tip" value="15" min="0" max="30"></slider>
  <out id="total">拖动滑块实时计算</out>

  @on(tip)
  def update():
      amount = bill.num * (1 + tip.num / 100)
      save("last_tip", tip.num)
      say(f"含 {tip.num}% 小费总计：¥{amount:.2f}", to=total)
</py>
```
内置 `@on`、`@every(sec)`、`@after(sec)`、`say()`、`ask()`、`save()` / `load()` / `forget()`、`el.num`、`el.show()` / `.hide()` / `.toggle()`、`el.css(...)`、`fetch_json()` 和 `post_json()`，并 100% 兼容 v2.6 编号标签（`<py1>`、`<btn1>`）。

### 2. 秒开 UI（`<py fast>`）+ 后台 Python 线程（`<py worker>`）
轻量界面用 **MicroPython 1.26.0** 秒速启动，NumPy、pandas 与 CSV 计算丢给双向 **Pyodide 314.0.8** Web Worker——无需 COOP/COEP 响应头，支持环境时自动升级 `SharedArrayBuffer`：

```html
<py id="engine" worker packages="numpy" files="helpers.py, data.csv">
  import helpers, numpy as np

  def summarize(values):
      progress(100, "完成")
      say("处理完毕！", to="status")
      return {"mean": float(np.mean(values))}
</py>

<py fast>
  @engine.on("progress")
  def on_prog(p):
      say(f"{p['value']}% — {p['label']}", to="status")

  stats = await engine.summarize([10, 20, 30])
</py>
```

### 3. 隐私优先的浏览器文件读写
打造“文件绝不上传服务器”的 CSV、JSON 与数据分析工具：
```python
info = await read_file(csv_input)                # 读取 <input type="file">
download("report.csv", summary, "text/csv")      # 触发浏览器下载
q = params()                                     # 读取 ?query=params
await copy_text(summary)                         # 复制到剪贴板

@on_error
def recover(msg):
    say(f"已捕获错误：{msg}", to=status)
```

### 4. 按需使用的可选扩展
- **2D Game Kit（`from pytml import ...`）** — 仅在导入时按需编译：`Canvas`、`@loop`、`keys`、`gamepad`、`controls`、触控 `dpad` / `joystick`、`SpriteSheet`、`Animation`、Web Audio `sfx`、`Vec2` / `Rect` 与 `HighScores`。 → [Game Kit 文档](docs/GAME_KIT.md)
- **隔离客户端模块（`<py sealed="logic.py">`）** — 将辅助模块打包为 `.pysec`（可选由用户现场输入 PBKDF2 口令解密）。 → [免命令行封装器](/seal.html)
- **远程安全桥接（`<py secure="/api/secure">`）** — 通过 JSON 调用真实后端，将 API 密钥、鉴权与核心逻辑留在服务器。 → [安全代码文档](docs/SECURE_CODE.md)

---

## 配合 AI 编程工具使用（Cursor / Claude / ChatGPT / Gemini）

Pytml 提供官方 LLM 索引，帮助 AI 助手准确生成 **Pytml 2.7.2 语法**，而不是混淆成 PyScript：

- 精简索引：[`llms.txt`](llms.txt)（`https://pytml.js.org/llms.txt`）
- 单页完整速查表：[`llms-full.txt`](llms-full.txt)（`https://pytml.js.org/llms-full.txt`）

**Vibe Coding 可直接复制的提示词：**
> 请使用 Pytml 2.7（不要用 PyScript）将此功能做成单个独立 HTML 文件，严格遵循 `https://pytml.js.org/llms-full.txt` 的语法规范。

---

## 最适合使用 Pytml 的场景

- **教学与课堂** — 发一个 `.html` 交互练习页，零安装、离线可打开。
- **数据与内部小工具** — 把 CSV 清洗器、计算器、报表做成单个静态链接直接分享。
- **黑客松与原型** — 2 分钟部署到 GitHub Pages。
- **独立网页小游戏** — 把 Canvas、音效、手柄支持塞进一个 HTML 文件。

---

## 文档与链接

| 资源 | 链接 |
| :--- | :--- |
| 初学者指南 | [docs/BEGINNER_GUIDE.md](docs/BEGINNER_GUIDE.md) |
| 生产级 Web 应用 | [docs/PRODUCTION_APPS.md](docs/PRODUCTION_APPS.md) |
| Game Kit 文档 | [docs/GAME_KIT.md](docs/GAME_KIT.md) |
| 安全代码与打包 | [docs/SECURE_CODE.md](docs/SECURE_CODE.md) |
| API 参考 | [docs/README.md](docs/README.md) |
| 在线演示 | [pytml.js.org/demo.html](https://pytml.js.org/demo.html) |
| AI 参考 | [llms.txt](llms.txt) · [llms-full.txt](llms-full.txt) |

---

## 安全边界说明

- 默认通过 `element.text`（`textContent`）写入文本，可防 XSS；如使用 `element.html`，请先用 `escape()` 转义用户输入。
- 任何在没有用户输入口令的情况下发往浏览器的代码都可被访客查看。真正的 API 密钥、密码和权威鉴权请务必放在 `<py secure="/api/...">` 对应的后端服务器上。

## 许可证与支持

基于 **Apache 2.0 许可证**开源。

<div align="center">

如果 Pytml 帮你省下了一台服务器，或让用 Python 写网页变得有趣，欢迎 **[到 GitHub 点个 Star](https://github.com/NodeX-AR/Pytml)**，让更多开发者发现它。

</div>
