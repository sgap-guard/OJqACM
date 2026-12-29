# 第三方组件与版权清单

本文件列出 OJqACM 使用到的第三方组件、它们各自的权利人与许可证，并说明与本项目 GPLv3 的关系。**各依赖的完整许可证原文见 [`THIRD_PARTY_NOTICE`](THIRD_PARTY_NOTICE)。**

**一句话结论**：本仓库的源代码为本项目原创，**不内置任何第三方 JavaScript 库**（无 `package.json`、无 `node_modules`、页面不引用任何 CDN）；下面列出的组件都由系统在**运行时**提供，不随本项目的压缩包分发，**版权各归其作者/组织所有**。

**桌面端补充**：`desktop/` 可执行文件静态链接 Wails v2 等 19 个 Go 模块（清单与原文见 [`THIRD_PARTY_NOTICE_GO.md`](THIRD_PARTY_NOTICE_GO.md)），并依赖系统 WebView2 / GTK / WebKitGTK；详见下文第 0 节。

---

## 0. 桌面端（desktop/）内嵌 Go 模块与平台运行时

桌面端可执行文件（Windows / Linux）静态链接 Wails v2 等 19 个 Go 模块；完整清单、版本、许可证与原文见 [`THIRD_PARTY_NOTICE_GO.md`](THIRD_PARTY_NOTICE_GO.md)。关键组件：

| 组件 | 版本 | 用途 | 许可证 | 版权归属 |
| --- | --- | --- | --- | --- |
| Wails v2 | v2.17.6 | 桌面窗口、资源服务与构建框架 | MIT | © 2018-Present Lea Anthony |
| go-webview2 | v1.0.22 | Windows WebView2 绑定 | MIT | © 2020 John Chadwick；部分 © 2017 Serge Zaitsev |
| golang.org/x/crypto / x/net / x/sys / x/text | v0.57.0 / v0.60.0 / v0.48.0 / v0.42.0 | scrypt、AES-GCM、网络 / 系统 / 文本支持 | BSD-3-Clause | © 2009 The Go Authors |
| 其余 13 个间接模块 | 见通知文件 | 日志 / 终端、mime、uuid、反射等 | MIT / BSD-2-Clause / BSD-3-Clause / Apache-2.0 / Unlicense OR MIT | 各自作者（见通知文件） |
| Microsoft Edge WebView2 Runtime | 系统版本 | Windows 窗口渲染（系统提供） | Microsoft 专有软件许可 | © Microsoft |
| AppImage runtime | AppImageKit | Linux AppImage 运行时 | MIT | © AppImage 项目贡献者 |

说明：

- 桌面端不捆绑编译器、解释器、isolate、Node.js 或 GTK / WebKit 库；Linux 包依赖系统的 `libgtk-3-0` / `libwebkit2gtk-4.1-0`（Fedora：`gtk3` / `webkit2gtk4.1`），其许可证由各发行版履行。
- NSIS 安装包内嵌 Microsoft 官方 WebView2 引导程序，仅在系统缺少运行时用于安装；该组件受 Microsoft 许可证约束，不改变本项目 GPLv3 许可。
- 构建期工具（Go 工具链、Wails CLI、NSIS、rpmbuild、appimagetool 等）不随分发包分发。

---

## 1. 运行时依赖（外部程序，不随包分发）

| 组件 | 在本项目中的作用 | 版本 | 许可证 | 版权归属 | 来源 |
| --- | --- | --- | --- | --- | --- |
| **Node.js** | 运行 HTTP 服务、判题调度、文件与压缩等全部后端逻辑 | 本机实测 v22.22.3，要求 ≥ 18 | MIT | © Node.js contributors / OpenJS Foundation | <https://nodejs.org> |
| **isolate** | Linux 判题沙箱（仅 Debian / Ubuntu）：每道提交经 `--init` / `--run` / `--cleanup` 以独立进程调用 | 本机实测 2.7 | GPL-2.0-or-later | © 2012–2026 Martin Mareš、Bernard Blackham（程序自述：`(c) 2012--2026 Martin Mares and Bernard Blackham`） | <https://github.com/ioi/isolate> |
| **GCC / G++** | 编译 C、C++ 提交（沙箱内或本机进程） | 本机实测 12.3.0 | GPL-3.0-or-later（含 GCC Runtime Library Exception） | © Free Software Foundation, Inc. | <https://gcc.gnu.org> |
| **Python 3** | 解释执行 Python 提交，`py_compile` 做语法检查 | 本机实测 3.13.13 | PSF-2.0 | © Python Software Foundation | <https://www.python.org> |
| **OpenJDK（javac / java）** | 编译并运行 Java 提交 | 本机实测 17.0.12 | GPL-2.0-or-later（含 Classpath Exception） | © Oracle 及 OpenJDK 贡献者 | <https://openjdk.org> |
| **Go 工具链（go）** | 编译并运行 Go 提交；沙箱内调用 `go build` | 本机实测 1.26.8 | BSD-3-Clause | © The Go Authors / Google LLC | <https://go.dev> |
| **systemd** | 仅 Linux：`isolate.service`（cg-keeper）提供 cgroup 委托，实现内存与进程数限额 | 本机实测 255 | LGPL-2.1-or-later | © systemd 贡献者 | <https://systemd.io> |
| **系统工具**：bash、coreutils、curl、gpg、apt/dpkg、systemd | `tools/isolate-setup.sh` 在 Debian / Ubuntu 上安装 isolate 时调用（导入签名 key、写入 apt 源、装包、启停服务） | 随发行版 | 各自许可证（GPL 系列等） | 各自作者 | 发行版软件源 |
| **浏览器** | 运行前端页面（MathML 原生渲染公式、Canvas 绘制彩带） | Chrome / Edge / Firefox 最新版 | 各自许可证 | 各自作者 | 浏览器厂商 |

### 1.1 34 种判题语言运行时

| 组件 | 作用 | 许可证（SPDX） | 版权归属 | 来源 |
| --- | --- | --- | --- | --- |
| GCC / G++ / GDB | C、C++、Objective-C 编译与调试 | GPL-3.0-or-later（GCC 含 Runtime Library Exception） | © Free Software Foundation, Inc. | <https://gcc.gnu.org> |
| OpenJDK（javac / java） | Java、Kotlin、Scala 编译与运行 | GPL-2.0-or-later WITH Classpath-exception-2.0 | © Oracle 与 OpenJDK 贡献者 | <https://openjdk.org> |
| Python 3 | Python 解释执行 | PSF-2.0 | © Python Software Foundation | <https://www.python.org> |
| PyPy3 | PyPy3 解释执行 | MIT | © PyPy 项目贡献者 | <https://www.pypy.org> |
| .NET 10.0 LTS（dotnet） | C# 编译与运行 | MIT | © .NET Foundation / Microsoft | <https://dotnet.microsoft.com> |
| Kotlin（kotlinc） | Kotlin 编译 | Apache-2.0 | © JetBrains s.r.o. | <https://kotlinlang.org> |
| Scala（scalac / scala） | Scala 编译与运行 | Apache-2.0 | © Scala 项目贡献者 | <https://www.scala-lang.org> |
| Go 工具链 | Go 编译 | BSD-3-Clause | © The Go Authors | <https://go.dev> |
| Rust（rustc） | Rust 编译 | MIT OR Apache-2.0 | © Rust 项目贡献者 | <https://www.rust-lang.org> |
| Swift（swiftc） | Swift 编译 | Apache-2.0 | © Swift 项目贡献者 | <https://www.swift.org> |
| D（dmd / ldc2 / gdc） | D 编译 | BSL-1.0 | © D 语言基金会 | <https://dlang.org> |
| Free Pascal（fpc） | Pascal 编译 | GPL-2.0-or-later | © Free Pascal 团队 | <https://www.freepascal.org> |
| Ruby | Ruby 解释执行 | Ruby OR BSD-2-Clause | © Ruby 项目贡献者 | <https://www.ruby-lang.org> |
| PHP CLI | PHP 解释执行 | PHP-3.01 | © The PHP Group | <https://www.php.net> |
| Node.js | JavaScript 运行、TypeScript 运行 | MIT | © OpenJS Foundation | <https://nodejs.org> |
| TypeScript（tsc） | TypeScript 编译 | Apache-2.0 | © Microsoft | <https://www.typescriptlang.org> |
| Racket | Racket 解释执行 | MIT OR Apache-2.0 | © Racket 项目贡献者 | <https://racket-lang.org> |
| SBCL | Common Lisp 解释执行 | Public Domain OR BSD-2-Clause | © SBCL 贡献者 | <https://www.sbcl.org> |
| GHC | Haskell 编译 | BSD-3-Clause | © GHC 贡献者 | <https://www.haskell.org/ghc> |
| OCaml（ocamlc） | OCaml 编译 | LGPL-2.1-or-later | © OCaml 贡献者 | <https://ocaml.org> |
| Lua | Lua 解释执行 | MIT | © Lua.org / PUC-Rio | <https://www.lua.org> |
| Perl | Perl 解释执行 | Artistic-1.0-Perl OR GPL-1.0-or-later | © Perl 贡献者 | <https://www.perl.org> |
| GNU AWK（gawk） | AWK 解释执行 | GPL-3.0-or-later | © Free Software Foundation | <https://www.gnu.org/software/gawk> |
| GNU Octave | Octave 解释执行 | GPL-3.0-or-later | © Octave 贡献者 | <https://octave.org> |
| R（Rscript） | R 解释执行 | GPL-2.0-or-later | © R Foundation | <https://www.r-project.org> |
| GNAT（gnatmake） | Ada 编译 | GPL-3.0-or-later | © AdaCore / FSF | <https://www.gnu.org/software/gnat> |
| Nim | Nim 编译 | MIT | © Nim 贡献者 | <https://nim-lang.org> |
| SWI-Prolog（swipl） | Prolog 解释执行 | BSD-2-Clause | © SWI-Prolog 贡献者 | <https://www.swi-prolog.org> |
| Mono（mcs / mono） | Mono C# 编译与运行 | MIT | © .NET Foundation | <https://www.mono-project.com> |
| Crystal | Crystal 编译 | Apache-2.0 | © Crystal 贡献者 | <https://crystal-lang.org> |
| Vala（valac） | Vala 编译 | LGPL-2.1-or-later | © GNOME Foundation | <https://vala.dev> |
| NASM / GNU binutils | 汇编与链接 | BSD-2-Clause / GPL-3.0-or-later | © NASM 贡献者 / FSF | <https://www.nasm.us> |

> 这些组件均由系统在运行时提供，不随本项目源码包分发。若你在自己的发行包中打包编译器或运行时，必须保留其版权与许可声明，并履行对应许可证（尤其是 GPL 系列）的源码提供义务。

> 上表的版本是本项目验证时的实测值，不是硬性绑定；更高版本一般同样可用（`isolate` 需 2.x）。

## 2. 本项目未使用的第三方库（显式排除）

为了避免“零依赖”被误读，这里明确列出**没有**使用的东西：

- 前端框架与工具链：React、Vue、Svelte、jQuery、webpack、Vite、TypeScript 编译器；
- 代码编辑器：CodeMirror、Monaco、Ace；
- 高亮与 Markdown：highlight.js、Prism、marked、markdown-it；
- 公式渲染：KaTeX、MathJax；
- 压缩与协议：jszip、archiver、ws、socket.io；
- 后端框架：Express、Koa、Fastify。

对应能力全部自研，代码在本仓库内：

| 能力 | 实现位置 | 说明 |
| --- | --- | --- |
| 代码编辑器（高亮 / 补全 / 缩进 / 格式化） | `public/editor.js` | 自研，无外部内核 |
| LaTeX 子集 → MathML | `public/latex.js` | 自研；用浏览器原生 MathML 渲染，不引入 KaTeX/MathJax |
| Markdown 渲染 | `public/app.js`（`App.md`） | 自研，公式先提取再转义 |
| ZIP 读写（题目包） | `lib/zip.js` | 自研格式处理，压缩/解压调用 Node 内置 `zlib` |
| WebSocket 推送 | `lib/ws.js` | 自研 RFC 6455 子集（握手、掩码帧、ping、心跳） |
| HTTP 服务、路由、持久化 | `server.js`、`lib/store.js` | 只用 Node 标准库 `http`/`fs`/`path`/`os` |
| 判题隔离调用 | `lib/isolate.js` | 以子进程方式调用外部 `isolate`，不复制其代码 |

## 3. 素材与视觉参考

- 没有引入任何第三方字体文件、图标库或图片素材；界面图标为内联 SVG / 纯 CSS，字体使用系统字体栈。
- 深色/浅色配色**参考**了 VS Code 默认主题的色值（MIT，© Microsoft），仅作为取色灵感，未复制其代码或样式表。
- 示例题目与题面为本项目原创；用户上传的题面图片保存在 `data/uploads/`，版权归上传者。

## 4. 版权归属声明（重要）

- **本项目自己的代码**：© 2026 OJqACM 项目作者，按 GNU GPL v3（或更高版本）发布，全文见 [`LICENSE`](LICENSE)。
- **上表中的第三方组件**：**版权各归其作者/组织所有**，各自按其自身许可证分发。本清单只做说明，不改变、也不能改变任何组件的许可条款。
- 本项目对第三方组件的名称、商标不主张任何权利；文中出现的产品名仅用于指代与说明。
- 如果你在分发中**打包了**第三方组件（例如把 `isolate` 二进制、编译器一起塞进你的发行包），必须同时履行该组件自己的许可证义务：
  - `isolate`（GPL-2.0+）：分发二进制时须附带对应源码或书面报价，并保留其版权与许可声明；
  - GCC（GPL-3.0+ 及运行时例外）、OpenJDK（GPL-2.0+ 及 Classpath 例外）：按其例外条款处理运行时库；
  - Node.js（MIT）、Python（PSF-2.0）、Go（BSD-3-Clause）：保留版权与许可声明即可。

## 5. 与本项目 GPLv3 的关系

- `isolate` 是**独立可执行程序**，本项目通过 `child_process` 调用其命令行，不链接、不复制、不修改其代码，因此不构成衍生作品；本项目采用 GPLv3 与调用 GPL-2.0+ 程序并不冲突。
- Node.js（MIT）、Python（PSF-2.0）、OpenJDK（GPL-2.0+ 例外）、Go（BSD-3-Clause）与本项目 GPLv3 组合属于常见且兼容的搭配。
- 本项目以 **GPL-3.0-or-later** 发布。**GPLv3 仅在分发/convey 时触发源码义务；纯本地使用或局域网内部使用不触发该义务。** 发生分发时：
  1. 附上完整对应源码（含你对本项目所做的修改），
  2. 保留版权声明与 `LICENSE`，
  3. 以同一许可证（GPLv3 或更高版本）授权你的衍生作品。

## 6. 许可证文本与校验

- `LICENSE` 为 GNU General Public License Version 3（29 June 2007）全文，取自 <https://www.gnu.org/licenses/gpl-3.0.txt>，**任何条款都未改写**。
- 校验值：`md5: 1ebbd3e34237af26da5dc08a4e440464`（674 行，35149 字节）。
- 若本项目仓库内 `LICENSE` 的校验值与此不同，请以 <https://www.gnu.org/licenses/gpl-3.0.txt> 的官方文本为准并提 issue 说明。

---

最后更新：2026-12-20。组件清单如与实际依赖不一致，欢迎指出，我们按“以实际为准”修订。
## 3. 前端字体资源（随仓库分发）

项目在 public/fonts/ 内置以下 Latin 子集 WOFF2 字体，用于设置页的代码字体与全站字母/数字显示。字体版权归原作者/组织所有，按 SIL Open Font License 1.1 分发；OFL 1.1 全文见 public/fonts/OFL-1.1.txt。

| 文件 | 字体 | 版权归属 | 许可证 |
| --- | --- | --- | --- |
| NotoSansMono-Regular-latin.woff2 | Noto Sans Mono | © Google | SIL OFL 1.1 |
| SourceCodePro-Regular-latin.woff2 | Source Code Pro | © Adobe | SIL OFL 1.1 |
| JetBrainsMono-Regular-latin.woff2 | JetBrains Mono | © JetBrains s.r.o. | SIL OFL 1.1 |
| FiraCode-Regular-latin.woff2 | Fira Code | © The Fira Code Project Authors | SIL OFL 1.1 |
| CascadiaCode-Regular-latin.woff2 | Cascadia Code | © Microsoft Corporation | SIL OFL 1.1 |
| MonaspaceNeon-Regular-latin.woff2 | Monaspace Neon | © GitHub, Inc. / The Monaspace Project Authors | SIL OFL 1.1 |

以下字体不随仓库分发，只作为本机系统字体或回退使用：

| 字体 | 版权归属 | 说明 |
| --- | --- | --- |
| Noto Sans Mono CJK | © Google | 本机系统字体，OFL 1.1 |
| Consolas | © Microsoft | 专有系统字体，不得再分发 |
| Menlo、Monaco | © Apple | 专有系统字体，不得再分发 |
| Courier New | © Monotype / Microsoft | 专有系统字体，不得再分发 |
| Cascadia Next | © Microsoft | 本机字体优先；缺失时回退 Cascadia Code |

字体名称和版权声明不得删除；若二次分发本项目，必须保留本清单与 OFL 文本，并遵守 OFL 对字体文件再分发的要求。
