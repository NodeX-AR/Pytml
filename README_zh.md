# PYTML - 在浏览器中运行 Python

[![Wikidata](https://img.shields.io/badge/Wikidata-Q140185675-006699?logo=wikidata&logoColor=white)](https://www.wikidata.org/wiki/Q140185675)
[![Website](https://img.shields.io/badge/🌐%20Website-pytml.js.org-3b82f6?style=for-the-badge&logo=google-chrome&logoColor=white)](https://pytml.js.org/)
[![GitHub stars](https://img.shields.io/badge/⭐%20Star%20on%20GitHub-yellow?style=for-the-badge&logo=github&logoColor=black)](https://github.com/NodeX-AR/Pytml)
[![License](https://img.shields.io/github/license/NodeX-AR/Pytml)](https://github.com/NodeX-AR/Pytml/blob/main/LICENSE)
[![GitHub issues](https://img.shields.io/github/issues/NodeX-AR/Pytml)](https://github.com/NodeX-AR/Pytml/issues)
[![GitHub last commit](https://img.shields.io/github/last-commit/NodeX-AR/Pytml)](https://github.com/NodeX-AR/Pytml/commits/main)
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/15994/badge)](https://www.bestpractices.dev/projects/15994)

---
[English (英语)](README.md) | [日本語 (日语)](README_ja.md) | [Deutsch (德语)](README_de.md) | 简体中文
---
# Pytml 实际应用演示

![Demo](snake.gif)
---
**零配置，在浏览器中运行 Python——无需服务器，只需一个 script 标签。**

Pytml 2.7 是一个支持 **Pyodide 314.0.7** 与 **MicroPython 1.26.0** 双引擎的轻量级 JavaScript 桥接库（含 VFS 文件挂载、双向 Web Worker、依赖管理与内置 Game Kit，gzip 仅 ~47 KB / 压缩版 ~172 KB）。它既适合 3 行代码的快速演示，也能直接用于生产级客户端 Web 应用：支持 `<py fast>` 极速冷启动、`files="..."`/`await mount(...)` 零配置虚拟文件系统、双向 `<py worker>` 后台线程（实时 UI/`progress()` 与自动 `SharedArrayBuffer`）、`packages="..."` 声明依赖、`read_file()`/`download()` 文件读写、`@on_error` 异常捕获以及 `<py sealed>` / `<py secure>` 安全隔离。
Pytml 2.7 **100% 向后兼容**所有 2.6 API，并内置按需延迟编译的 Game Kit（`pytml.game`）。

> **Pyodide 官方相关项目。感谢 Pyodide 团队的支持!**  
> **收录于 [Python 周刊第 772 期](https://www.pythonweekly.com/p/python-weekly-issue-772-november-19-2026)!**
---

## 快速开始

只需在 HTML 中添加一行:

```html
<script src="https://pytml.vercel.app/pytml.js"></script>
```

然后编写简洁的初学者语法:

```html
<py>
  <txt id="name">你的名字</txt>
  <btn id="go">打招呼</btn>
  <out id="msg"></out>

  @on(go)
  def greet():
      say(f"你好，{name.value}！", to=msg)
</py>
```

## Pytml 2.7.0 新特性

### 1. 更简单的初学者语法（完整保留 2.6 全部功能）
- **事件装饰器**: `@on(btn)`、`@on(input_el)`、`@on(form)` 或 `@btn.click`，支持 0 参数或 1 参数处理函数。
- **命名内联标签**: `<btn id="...">`、`<txt id="...">`、`<num id="...">`、`<slider id="...">`、`<out id="...">`、`<box id="...">`（同时继续支持 `<btn1>`、`<input1>`、`<txt1>`）。
- **秒级定时器**: `@every(1)` 和 `@after(2.5)`，并支持 `.stop()`。
- **便捷辅助函数**: `el.num`、`el.show()`、`el.hide()`、`el.toggle()`、`el.css(...)`、`say(..., to=...)`、`ask()`、`save()` / `load()` / `forget()`、`fetch_json()`、`post_json()`。
- **自动去缩进**: HTML 中带缩进的 `<py>` 代码块可直接运行，不会报错。

详见 [docs/BEGINNER_GUIDE.md](docs/BEGINNER_GUIDE.md)。

### 2. 安全代码选项与无服务器密封包
无需将外部 Python 源码暴露给页面脚本或“查看网页源代码”，即可安全收发数据与计算结果:

- **密封 Python 模块（`<py sealed="login.py">`）**: 在 HTML 中直接指向普通的 `.py` 文件。在 Vercel/Node 环境中，`/api/seal` 会拦截直接访问 `/login.py`（返回 `403`）并在请求抓取时于服务端实时加密；在 GitHub Pages / Netlify Git 推送时可通过内置工作流自动加密并剔除明文 `.py`；若使用纯拖放静态压缩包托管，可通过 [**无命令行浏览器封装器**](/seal.html)（或 `npm run seal -- page.html --strip`）打包:
  ```html
  <py id="auth" sealed="login.py"></py>
  <py>
    res = await auth.verify_login("demo", "pytml27")
    print(res)
  </py>
  ```
- **远程安全端点模式（`<py secure="...">`）**: 将真实 API 密钥和敏感服务端逻辑完全留在服务器端，浏览器只交换 JSON 数据:
  ```html
  <py id="vault" secure="/api/secure"></py>
  <py>
    res = await vault.verify_promo(code="PYTML27")
  </py>
  ```
  *(说明: 如需保护真实付费 API 密钥，请使用 `<py secure="...">` 配合无服务器函数或后端接口，因为浏览器直接请求第三方 API 时请求头必定会出现在浏览器 Network 面板中。)*

详见 [docs/SECURE_CODE.md](docs/SECURE_CODE.md)。

## 经典编号 UI、软件包与本地文件

原有的 `<py1>`、`<btn1>`、`micropip`（NumPy、pandas、Matplotlib）、`<py isolated>` 以及 `file://` 本地运行均完全保留。

## 功能特性

- 零配置——只需一个 script 标签（无需 `py-config` TOML 文件）
- 双引擎支持：完整版 **Pyodide 314.0.7** + 秒开级 **MicroPython（`<py fast>`）**
- 通过 `files="..."` 或 `await mount(...)` 零配置挂载多文件 VFS
- 双向 `<py worker>` 后台线程（无需 COOP/COEP 响应头即可实时更新 UI/`progress()`，并支持自动 `SharedArrayBuffer`）
- 更适合初学者的 `@on`、`@every`、`say()`、`ask()`、`save()`/`load()`
- 编号及命名式内联 UI 控件
- 无服务器加密 `.pysec` 密封包（`<py sealed="...">`）与远程安全桥接（`<py secure="...">`）
- Game Kit（`pytml.game`）：Canvas、循环、手柄、音效与排行榜
- 通过 `packages="..."`、`await install(...)` 与 `micropip` 支持科学计算库

## 链接

官方网站 → https://pytml.js.org/

演示 → https://pytml.js.org/demo.html

GitHub → https://github.com/NodeX-AR/Pytml

## 许可证

Pytml 基于 Apache 2.0 许可证开源。

## 安全说明

Pytml 默认使用 `element.text`（`textContent` API），可防御 XSS 攻击。如使用 `element.html`，请先通过 `pytml.escape()` 对用户输入进行转义。
