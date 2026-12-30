# 发行说明（Release Notes）

> 本文件按版本记录功能清单与已知限制，可直接用作 AtomGit「发行版 / Release」的说明正文。
> 项目性质、安全边界与协作约定以 [`README.md`](README.md) 与 [`SECURITY.md`](SECURITY.md) 为准。


---

## v1.5.3（2026-12-30）

**一句话**：补齐 Linux RPM 与 AppImage 的分发配置，使其与 deb 包的文档、许可、依赖与桌面集成口径一致，并构建 1.5.3 Linux 分发包。

### Linux 打包配置

- **RPM**：补充 `Recommends: gcc` 与 `Recommends: python3`；随包加入 `copyright`；保留 `gtk3`、`webkit2gtk4.1` 运行依赖与 `/usr/share/doc/ojqacm/` 文档目录。
- **AppImage**：补充 `/usr/share/doc/ojqacm/copyright`；桌面文件、256×256 图标、`LICENSE`、第三方通知、源码说明与 deb 包保持一致。
- **版本**：`server.js`、`desktop/wails.json`、`desktop/internal/server/server.go`、`project.nsi` 及 README 中的当前版本统一为 1.5.3。
- **构建**：在 WSL Ubuntu 26.04 执行 `bash desktop/scripts/package-linux.sh`，生成 tar.gz、deb、rpm、AppImage 与 `SHA256SUMS-linux.txt`。

### 验证与限制

- 已生成 1.5.3 六个桌面分发包与 Node 运行版 zip：Windows portable zip / NSIS setup.exe，Linux tar.gz / deb / rpm / AppImage，以及 `OJqACM-1.5.3-node.zip`。
- 已核对 RPM 元数据包含 `gtk3`、`webkit2gtk4.1`、`gcc`、`python3`，且包内包含 `copyright`；AppImage 解包后包含 desktop 文件、图标、`copyright`、`LICENSE` 与 `SOURCE.txt`。
- 校验值位于 `desktop/build/dist/SHA256SUMS-windows.txt`、`SHA256SUMS-linux.txt` 与 `SHA256SUMS-node.txt`。
- 本轮不修改 tag、不创建 Release、不执行 commit/push；发布由维护者自行完成。

## v1.5.0（2026-12-30）

**一句话**：新增 Go + Wails 桌面端与 Windows / Linux 六种分发包、Node 运行版 zip；同步近三次提交的外观配色、全屏布局、界面设置、内置字体与题面导出更新，并补齐贡献指南与版权许可文档。

### 桌面端（新增，Go + Wails）

- **原生桌面端**：新增 `desktop/`（Go 1.26 + Wails v2.17.6），单进程内嵌 HTTP 服务并嵌入原 `public/` 前端，运行时不依赖 Node.js；接口路径、JSON 结构、Cookie 语义与 Node 版一致，兼容既有 `data/*.json` 与默认账号 `user/user`。
- **判题与后端**：完成 M0–M2 范围：内嵌服务、基础 API、34 门语言编译与判题、本机进程与 Linux isolate / WSL2 isolate 执行器、SPJ、WebSocket 判题广播、重判、环境探测等。Windows 默认使用本机进程；Debian / Ubuntu 检测到 isolate 且 cgroup 可用时自动启用隔离；原生 Windows 可通过 `OJQ_SANDBOX=wsl` 选用 WSL2 isolate。
- **性能修复**：登录后首屏等待从首次约 40 秒压到约 0.3 秒（环境探测并行、Windows PATH 直接查找、后台预热）；跳转等待点优化（启动预热串行、WSL 探测合并、`/api/problems` 版本缓存，设置页 / 提交详情 / 草稿读取毫秒级）；Windows 判题内存采样由每次 `tasklist`（约 1.35–1.48 秒）改为 `psapi!GetProcessMemoryInfo`，计时扣除句柄与 Job 准备开销，C/C++/Python 稳态提交快于 Node 版。
- **分发包（1.5.0）**：Windows portable zip 与 NSIS 安装包（当前用户安装、无需管理员，中文界面、GPL 许可证页、随包许可文件、保留用户数据）；Linux AppImage、deb、rpm、tar.gz；新增 Node 运行版 `OJqACM-1.5.0-node.zip`（仅保留双端运行文件：`server.js`、`lib/`、`public/`、`start-local.bat/.sh`、`stop.bat/.sh/.ps1`、`tools/isolate-setup.sh` 与 `LICENSE`，可直接 `node server.js` 或 `start-local.bat(.sh)`，不包含 `data/`、`desktop/` 与上层说明文档）。
- **打包与构建**：`desktop/scripts/package-windows.ps1`、`desktop/scripts/package-linux.sh`、`tools/package-node-zip.py`；产物位于 `desktop/build/dist/`，生成 `SHA256SUMS-windows.txt` / `SHA256SUMS-linux.txt` / `SHA256SUMS-node.txt`。暂不提供 macOS 二进制分发。
- **许可与版权**：桌面端与分发包按 GPL-3.0-or-later 发布，版权声明统一为 `Copyright (C) 2026 OJqACM SGAP`；随包附带 `LICENSE`、`THIRD_PARTY_NOTICE`、`THIRD_PARTY_NOTICE_GO.md`（19 个内嵌 Go 模块许可证原文）、`third-party.md` 与 `SOURCE.txt`；README 补齐桌面端安装说明与 GPLv3 源码提供义务（二进制发布须在同一发布页附对应版本源码或在 `SOURCE.txt` 给出获取方式）。

### 外观配色、答题区与全屏布局（7f6444b）

- **顶栏导航配色**：新增顶栏导航文字颜色与边框颜色设置，深色壁纸下顶栏保持可读；品牌 `q` 跟随主标题颜色；预设颜色调整为 `#00ffe0` / `#ff2400` / `#8b00ff`。
- **答题区与结果背景**：题面样例输入/输出框新增独立「样例框不透明度」滑块（0–100%，默认 73%）；答题框不再另铺壁纸，结果提示文字固定（默认黑色、深色主题白色），自定义输入处与结果方框同色。
- **全屏与间距**：全屏 `.app` 最宽 1560 px，放大各级字号，顶栏按键间距增至 8 px；1303 px 视口无横向溢出；壁纸铺满整页并固定显示。

### 界面设置、内置字体与题面导出（5c7b546）

- **内置字体**：新增 6 个 SIL OFL 1.1 Latin 子集 WOFF2 字体（Noto Sans Mono、Source Code Pro、JetBrains Mono、Fira Code、Cascadia Code、Monaspace Neon），设置页可切换代码字体并显示 52 字母 / 10 数字 / 常见符号快速预览；保留本机字体优先与中文界面字体回退；补充字体版权表、`public/fonts/OFL-1.1.txt`、`public/fonts/README.md` 与 `third-party.md` 第 3 节。
- **界面设置**：新增界面材质（默认 / 亚克力 / 液态玻璃）、默认模式不透明度、壁纸铺满整页固定显示；补充「vibe coding / AI 生成」项目性质说明与界面材质/配色实验性提示。
- **题面导出**：题单 / 题面支持导出题面 PDF 与题面包 zip（登录用户），个人题目导出与统计导出入口继续保留；相关按钮与说明同步更新。

### 文档与协作（caa7863）

- 扩写 `CONTRIBUTING.md` 与 `CODE_OF_CONDUCT.md`，补齐贡献流程、行为准则与协作约定。

### 验证与限制

- 已通过全部 JavaScript `node --check`、`git diff --check`、桌面端 Go 单元测试与判题集成测试（AC/WA/PE/CE/RE/TLE/MLE、Python/Java/SPJ/RunOnce；Linux isolate 与 WSL2 isolate 集成通过）；Windows Wails 构建、NSIS 安装 / 启动 `/api/ping` / 卸载清理验证通过；Linux deb/rpm 元数据与文件清单、tar.gz 结构、AppImage 解包与 xvfb 下启动 `/api/ping` 验证通过；Node zip 解压后 `node server.js` 与 `start-local.sh` 均可启动并自动生成 `data/`。
- 限制：Windows 二进制未签名；rpm 未在 Fedora 实机安装，deb 未在真实 Ubuntu 桌面通过 apt 安装；AppImage 仅 xvfb 无头冒烟，Wayland、中文输入法与分数缩放未实机验证；macOS 二进制暂不提供；桌面端 M3 剩余模块（站外拉题、AI、题目 / 题单写操作与导入导出、个人资料导入导出、题目澄清等）尚未迁移。
- 本次仅生成本地 commit 与 1.5.0 分发包，**未执行推送、创建 tag 或创建 Release**，由仓库维护者自行发布；发布二进制时请按 README 第 16 章在同一发布页附对应版本源码归档。

---

## v1.2.0（2026-12-25）

**一句话**：Windows 推荐在 WSL 中按原生 Ubuntu 运行并保留 isolate，新增分页与分类搜索、站点图标；README 精简并同步 WSL、多用户、导出与 Java 17 / 21 / 27 说明。

### Windows / WSL

- **首选 WSL**：Windows 用户优先使用 GitHub WSL 安装包 + 南大 Ubuntu 26.04.1 `.wsl` 镜像，在 WSL 内按普通 Ubuntu 安装与运行，保留 isolate 沙箱。
- **安装路径**：README 增加换南大源、安装编译工具、手动四步安装 isolate、`./start-local.sh` 启动与 Windows 浏览器访问的完整顺序。
- **root / sudo su**：WSL 登录即 root 时**不需要 adduser**，直接按 README 四步手动安装 isolate 后启动；普通用户直接运行 `tools/isolate-setup.sh`，脚本自动 sudo。
- **脚本提示**：`tools/isolate-setup.sh` 增加 WSL 检测、当前用户显示与 root / `sudo su` 提示；仍拒绝 `OJ_USER=root`，Debian / Ubuntu 安装、ACL、组授权与验签逻辑未改。
- **原生 Linux 不变**：Linux 安装、启动脚本与 isolate 方案保持原样；原生 Windows 仅作为 WSL 不可用时的备选，且没有 isolate。

### 题库、题单与界面

- **分页**：首页题库、题单详情与模拟考试支持每页 10 / 20 / 50 / 100 / 200 条，底部提供首页、上一页、下一页、末页与快速跳页。
- **分类搜索**：页面搜索框或 `/` 键打开搜索弹窗，可按来源、标签、知识点、难度筛选并跳转题目；题单内搜索会保留题单上下文。
- **站点图标**：新增多尺寸 `public/favicon.ico`，浏览器标签页、收藏与 README 顶部统一使用该 logo；离线单文件版构建时以 data URI 内联。
- **README 精简**：合并重复的 Windows / Node.js / isolate 权限与版本检查段落，保留可执行命令，并补充 WSL 与 root 场景。

### 回归核对

- **Java**：判题标准保持 17 / 21 / 27，按 `javac --release` 实测；当前测试机 JDK 25 下 27 档显示不可用。
- **导出**：题单完整 PDF 由浏览器打印视图生成；题面 zip 包含 `problem.md`、`samples/` 与 `tests/`。
- **多用户**：默认账号 `user` / `user`，登录需用户名与密码，右上角可切换账户、修改密码、退出。
- **题单示例**：S0002 共 40 题，导出的题面包包含样例与测试点文件。

### 验证与限制

- 已通过全部 JavaScript `node --check`、`bash -n tools/isolate-setup.sh`、`git diff --check` 与离线单文件构建（约 1,885.2 KB）；favicon 经 HTTP 访问核对为 `image/x-icon`。
- `POST /api/problems/statements` 对 S0002 的 40 题返回 1,801 个文件，样例与测试点齐全；PDF 打印视图用 40 道算法题核对全部入稿。
- WSL / Ubuntu 26.04.1 安装流程未在 Windows 实机执行；当前测试机为 Linux。Java 27 档未本机实编译。
- 原生 Windows 判题仍为本机进程；WSL 需装好 isolate 后在「设置 → 判题执行」确认沙箱启用。
- 未执行推送、创建 Release 或创建 tag；由仓库维护者自行发布。

---

## v1.1.0（2026-12-21）

**一句话**：判题语言从 5 门扩展到 34 门，首页、题单详情与模拟考试的语言列支持在设置页选择最多 8 个，并补齐语言安装、路径检测与许可证文档。

### 多语言判题

- **34 门语言**：C、C++、Java、Python、PyPy3、C#、Kotlin、Scala、Go、Rust、Swift、Objective-C、D、Pascal、Ruby、PHP、JavaScript、TypeScript、Racket、Common Lisp、Haskell、OCaml、Lua、Perl、AWK、Octave、R、Ada、Nim、Prolog、Mono、Crystal、Vala、汇编。
- **必装与可选**：C/C++/Python 标记为必装；其余 31 门只检测、不强制安装，未检测到时只显示不可用，不阻止服务启动。
- **标准**：Java 固定 17 / 21 / 27 三档并按 `javac --release` 实测；C# 固定 .NET 10.0 LTS，只认 10.x SDK；其余语言使用本机检测到的最新版本。
- **运行方式**：原有 C/C++/Python/Java/Go 继续优先走 isolate；新增语言走本机进程，避免 isolate 未接入导致直接不可用。

### 首页、题单与考试表格

- **语言列可选**：设置页新增「题库 / 题单 / 考试语言列（最多 8 个）」，勾选超过 8 个会阻止并提示。
- **统一生效**：首页题库、登录态首页、题单详情和模拟考试共用同一套语言列设置；当前选择保存在浏览器 `ojq.homeLangs`。
- **固定列保留**：编号、题目、提交代码列固定，语言列可横向滚动，「最后提交时间」列始终保留。
- **修复**：登录态首页原先走批量选择渲染分支时漏传 `langs`，导致设置后仍显示全部 34 列；现已补传 `App.homeLangs()`。

### 设置、安装与许可证

- **路径检测**：设置页显示 34 门语言和 GDB 的检测状态，并增加每门语言的路径输入；环境列表、路径配置和模板标签限高滚动。
- **Node.js 最低版本**：调整为 20；`node:sqlite` 自动读取 Cookie 仍建议 22.5+，低于该版本可手动粘贴 Cookie，不影响服务与判题。
- **非 root 权限修复**：`tools/isolate-setup.sh --repair` 只重做 ACL / isolate 组 / setuid 验签；普通用户服务不需要以 root 运行，安装与授权仍需一次 sudo。
- **README 安装指南**：34 门语言逐门使用 `<details>` 给出 apt、dnf、Windows 安装方式，并包含 Node.js 安装与一键检查命令。
- **依赖补齐**：3.1.3 的 Linux 命令补齐各语言的构建工具、开发库与运行时依赖（如 C/C++ 的 build-essential/binutils、Python 的 dev 包、JDK、Rust/Swift 链接工具、Crystal/Vala/Nim 开发库）；章节开头补充 Windows 通用依赖（7-Zip、Git、Visual Studio Build Tools + Windows SDK、MSYS2）。
- **许可证**：README 新增语言运行时许可证表；`third-party.md` 新增 34 种语言运行时许可证、版权归属与来源。

### 验证与限制

- 已通过全部 JavaScript `node --check`、`node build-offline.js`（约 1844.5 KB）、`git diff --check` 与仓库跟踪文件无 CRLF 检查。
- `/api/env` 返回 34 门语言与 GDB，共 35 个编译器对象；必装语言为 C/C++/Python。
- `/api/run` 实际跑通 PyPy3、Rust、C#（.NET 10）的 AC 链路。
- 其余新增语言已完成检测与编译/运行命令接线，但未逐门实跑；新增语言走本机进程，不进入 isolate。
- 未执行推送、创建 Release 或创建 tag；由仓库维护者自行提交与发布。

---

## v1.0.10（2026-12-19）

**一句话**：扩展 VJudge / 计蒜客 / 牛客 tracker / 洛谷等站外题源与官方题号，补充榜单一血和状态颜色，并为 TLE / MLE / OLE 增加超限弹窗。

### 站外题目与题号

- **VJudge 比赛**：题单导入新增 VJudge `contest/xxxxxx`，读取比赛题目列表；需要登录时先在「设置 → 站外 Cookie」保存 VJudge Cookie，未登录会明确提示而不是静默失败。
- **计蒜客单题**：支持 `www.jisuanke.com/problem/Txxxx` 与旧域名 `nanti.jisuanke.com/t/xxxx`；设置页的站外 Cookie 列表新增/保留「计蒜客 Jisuanke」入口。
- **牛客每日一题**：支持 `nowcoder.com/practice/<hash>?channelPut=tracker2`，按页面题面与公开样例拉取，不再把 hash 当成普通题目 ID。
- **洛谷单题**：支持 `P`、`B`、`CF`、`AT`、`SP`、`UVA` 等官方题号前缀，也支持直接输入裸题号；不再只识别 `P`。
- **官方编号**：洛谷和计蒜客的新导入题目优先使用官方题号作为本地 ID，不再生成 `L0001` 一类自编号；官方题号已被占用时追加 `-2`、`-3` 兜底。旧题号保持不变。
- **脱敏**：导入界面与 README 中的示例统一使用 `x` 占位，不展示实际测试题集或题目编号。

### 考试榜单

- **一血标注**：每题最早 AC 的成员显示 ★，并高亮对应榜单格子。
- **状态颜色**：AC 绿色、CE 蓝色、其他非 AC 红色；按测试点计分的题单同样适用。
- **非 AC 次数**：ACM 赛制在题目格显示“非AC n”（含 CE）；AC 后的罚时仍只按首次 AC 前的非 CE 失败次数计算，两个口径分开显示。

### 判题提示

- **OLE 状态**：新增输出超限 `OLE`，提交状态由 8 种扩展为 9 种；本机进程与 isolate 两条路径都会在输出超过 64 MB 时判 `OLE`。
- **超限弹窗**：TLE、MLE、OLE 判题完成后自动弹出提示，分别说明超时、内存超限或输出超限，并附提交号、限制值、用时、内存和测试点错误信息。
- **提交筛选**：提交记录筛选与结果样式已同步支持 OLE。

### 同时包含的近期修复

- **个人信息备份**：设置页可导出/导入当前账号的提交、个人题单、私有题目、草稿与题单进度 JSON；导入按账号合并，不覆盖已有数据，不包含密码、会话和 AI Key。
- **PTA 限流**：PTA 题单详情请求遇到 429/503 自动按 `Retry-After` 或指数退避重试，并降低详情并发、增加请求间隔。
- **PTA 题面清理**：自动移除 `<br>` 与题面中重复的输入/输出样例段，避免题面重复占用页面和纸张空间。

### 验证与限制

- 已通过语法检查、离线单文件构建、模拟 HTTP 解析、临时服务官方题号测试、榜单单元测试和 65 MB 输出 OLE 实测。
- VJudge / 计蒜客等站点的真实页面可能受登录状态、反爬、Cookie 或改版影响；题单导入仍是实验性功能，失败时请在题库中手动录入。
- 未使用真实 VJudge 账号 Cookie 做完整端到端导入；VJudge 比赛无 Cookie 时会返回登录页。

---

## v1.0.6（2026-12-17）

**一句话**：增加 AI 编题与可选 AI 测试点生成，支持 PTA / 牛客 / 洛谷外部题单导入，并把个人导入数据与公开题库、离线发行版隔离。

### AI 编题与测试点

- **六家模型**：设置页支持豆包、千问、元宝、DeepSeek、千帆、Kimi，统一按 OpenAI 兼容接口调用；可配置模型名、BaseURL、温度和 API Key。
- **Key 加密**：每用户独立配置；API Key 使用 AES-GCM 加密，主密钥来自 `OJ_AI_MASTER_KEY` 或 `data/ai-master.key`，不回显明文。
- **AI 编题**：添加题目页可按方向和 0–5 星难度生成题面、样例和 20 个测试点，并用参考程序实际运行验证；验证不通过不填入表单。
- **AI 生成测试（可选）**：题目页和编辑页上方新增「AI 生成测试」按钮，为当前题目生成恰好 20 个测试点并验证；不点击完全不影响题目保存，生成时显示进度，失败显示具体错误，不再静默无响应。
- **权限**：管理员可在设置页给普通用户授权；无权限用户不显示 AI 操作入口。

### 站外题目与题单

- **PTA 单题**：支持完整题目链接拉取题面、样例、时间/内存/代码限制；私有题集可使用 PTA Cookie。
- **PTA 题单/考试**：支持 `problem-sets/<题集>/exam/overview` 导入，读取题单标题、总分、考试时间和全部编程题；重复导入按 `externalId` 复用已有题目。
- **牛客**：支持题单 collection 链接识别与题目选择；支持 `acm/contest/<比赛>` 整份比赛导入。
- **洛谷**：支持 `training/<题单>` 与公开题目列表的 `contest/<比赛>` 导入；比赛未公开题目列表时返回明确错误，不伪造题目。
- **公开样例说明**：PTA 题单使用 `#0`（全部测试用例）与 `#1`（AI 生成样例）两组评判用例；PTA、牛客、洛谷公开接口只返回公开样例，导入的只有测试样例，没有隐藏测试数据。题单导入功能只在维护者测试机实测有效，不代表所有设备、网络、Cookie 或站点版本均有效。
- **个人数据隔离**：外部导入的题目/题单标记为 `private` 并记录 `owner`，仅导入者（管理员可审计）可见，不进入公开题库。

### 编辑器与界面

- **编辑偏好**：设置页支持 Tab 长度（2/4/8，默认 4）、默认编辑模式（普通 / Vim / Emacs 基础按键）、全局代码字体、字号、默认格式化风格。
- **壁纸背景**：支持上传本地壁纸，网页背景与代码框局部使用同一图片；壁纸只保存在浏览器 `localStorage`。
- **界面**：新增壁纸、字体与代码框背景样式，保持编辑器可读性。

### 公开发行与文档

- **公开题库**：公开仓库和离线发行版只内联基础 22 题（A0001–A0022）、算法 40 题（B0001–B0040）与默认题单 S0001/S0002；`build-offline.js` 对数量做硬校验。
- **数据隔离**：`data/` 与 `dist/` 继续由 `.gitignore` 排除；外部题单、题面导出包与包含个人题目的离线文件不应提交到公开仓库。
- **README**：同步 AI 权限与 Key、题单导入、`#0/#1`、公开样例限制、设备兼容性、公开/个人数据隔离与优先从题单刷题的建议。
- **已知限制**：AI 生成依赖模型配置与网络，部分模型/接口可能失败；洛谷比赛只有在页面公开题目列表时可导入；浏览器真实点击与 macOS/Windows 多设备回归仍需按本机环境验证。

---

## v1.0.5（2026-12-17）

**一句话**：判题语言、算法题库与编辑器体验集中升级：新增 Go 与 O2 开关，算法题单扩展到 40 题，大纲改为 VS Code 风格的可折叠包含树，并补游客题单只读。

### 判题与工具链

- **Go 判题**：新增 Go 语言检测、模板、提交与判题；提交文件固定 `Main.go`，使用 `go build` 编译，设置页可配置 `go` 路径。
- **C/C++ O2 开关**：提交按钮旁提供 O2 优化开关（默认开启，可关闭）；其他语言不显示该开关。
- **Java 标准**：支持 `--release 17 / 21 / 27` 三档选择。
- **编译提示**：代码区增加帮助按钮，可查看当前语言、标准与完整编译命令。
- **判题健壮性**：补充 Go 工具链检测，完善编译参数透传与判题错误处理。

### 题库与题单

- **算法题单扩展**：S0002 调整为「基本算法与拔高算法（40 题）」，覆盖排序、前缀和、二分、DP、图论、莫队、BFS/DFS、记忆化搜索、最小生成树、红黑树、面向对象与数位 DP。
- **替换重合基础题**：移除与 S0001 明显重合的斐波那契、阶乘、素数、GCD/LCM、进制转换、回文与单词计数，改为扫雷、莫队、网格 BFS/DFS、滑雪记忆化、红黑树校验与银行账户等进阶题。
- **统一测试点**：全部 40 道算法题各 20 个测试点，每个 5 分，合计 800 个测试点。
- **游客只读**：未登录访客可浏览题库、题面、题单列表与题单详情；编辑、新建、参赛、澄清和答卷导出仍需登录。
- **种子升级**：内置算法题随种子版本同步更新，保留题单已有时间与封榜配置，不覆盖用户自建 B 题。

### 编辑器

- **代码大纲**：C/C++/Java 的 struct/class/union/enum、字段、全局变量与函数按包含关系树形展示，可展开/收起；Go 与 Python 增加类型、字段、函数、类与模块变量；点击条目跳行，输入自动刷新。
- **五语言补全**：扩充 C、C++、Python、Java、Go 关键字、类型、标准库函数、容器方法、常用代码片段与同文件标识符补全；Python 增加 `split` / `join` / `strip` / `items`，C++ 增加万能头与常用输入输出片段。
- **编辑体验**：行首 Tab 跳到首个非空白位置；缩进区 Backspace 按 4 空格层级删除；支持代码大纲代码块折叠。
- **Markdown**：支持线上图床图片及查询参数，保留表格渲染。

### 发行与文档

- **离线单文件版**：更新为 62 道题（22 道基础 + 40 道算法）与全部默认题单，仍可离线浏览、编辑、管理题单和统计，不提供判题。
- **README / third-party**：同步 Go、O2、Java 标准、代码大纲、游客权限、62 题与 800 个测试点等说明。
- **已知限制**：真实浏览器交互、macOS / Windows 实机回归仍需按本机环境验证；未逐题用五种语言实跑全部 800 个测试点。

---

## v1.0.0（2026-12-13）

**一句话**：一个零依赖的本地 Online Judge —— Node.js 原生 HTTP 服务 + 自研代码编辑器内核 + 离线单文件版本，面向个人与小范围教学练习。

### 判题

- **判题语言**：C、C++、Python、Java，每种语言独立记录 AC 状态与提交记录。
- **编译标准**：C 提供 `gnu23` / `gnu17` / `gnu11`；C++ 依次实测 `gnu++26 → gnu++23 → gnu++20 → gnu++17 → gnu++14 → gnu++11`，最高标准不可用时页面默认值与提交/自测自动降级；Python 用检测到的解释器版本；Java 提供 `--release 17 / 21 / 27` 三档，提交要求 `public class Main`。
- **判题后端**：Debian / Ubuntu 上检测到 isolate 可用时**固定进沙箱**（无网络、只读系统目录、看不到本机文件，时间 / 内存 / 进程数由 cgroup 硬限制）；Windows、其他 Linux 发行版或 isolate 不可用时自动使用**本机进程**，设置页只显示状态与「重新检测」。
- **判定状态**：AC、WA、PE、CE、RE、TLE、MLE、SE 共 8 种。
- **输出比对**：默认宽松比对（忽略 CRLF、行末空格、末尾空行，内容等价但排版不同判 PE），展示首个不同行的对照；题目可开启严格比对。
- **特殊评判**：题目可切换为浮点误差比较，或运行自定义校验器（C / C++ / Python），用于多解题、构造题与实数答案题。
- **资源限制**：时间倍率 C / C++ 1×、Python 3×、Java 2×；Python 内存额外放宽 96 MB，Java 用 `-Xmx` 限堆；支持题目级栈限制（isolate `--stack`、本机 `prlimit --stack`、Windows `-Wl,--stack`）；代码长度上限默认 600 KB（按 UTF-8 字节数校验）。
- **计时口径**：isolate 取沙箱报告的 CPU 时间（精度 1 ms，不足 1 ms 记 1 ms）；Windows 从子进程创建成功开始计时、扣除同编译器空 `main` 程序实测的 MinGW 启动基线，净耗时不超过 25 ms 的 C/C++ 测试点最多重跑 2 次取较小值以抑制调度抖动，最终不少于 1 ms。
- **内存口径**：isolate 取 `max-rss`（缺失时用 `cg-mem`）；本机进程轮询 RSS，超过题目限制判 MLE。
- **健壮性**：每个测试点独立进程、超时即强制结束整个进程树（Windows `taskkill /T /F`、Linux 进程组 `SIGKILL`）、单测试点输出体积有上限、判题队列单并发 FIFO。

### 题库与题面

- **富文本题面**：Markdown 渲染（标题、列表、表格、引用、代码块等），支持标签、知识点与来源。
- **公式与图片**：LaTeX 行内 `$...$` 与块级 `$$...$$` 由自研 LaTeX→MathML 转换、浏览器原生渲染，无 CDN；编辑页可一键上传图片并按内容哈希存入 `data/uploads/`。
- **样例与测试点**：题目可维护多组样例（展示用）与测试点（判题用），每个测试点可设分值。
- **难度指数**：0–5 星难度，题目列表与详情页显示星标。
- **作题导航**：题目页顶部「上一题 / 下一题」，按当前题单顺序切换，首尾禁用。
- **题库筛选**：按来源、标签 / 知识点、完成状态、关键词筛选，表格展示题目 / 各语言状态 / 运行时间 / 内存 / 最后一次提交时间 / 提交代码。
- **提交号**：新提交为 14 位 Base62 编号，用户可见 `sid` 为 SHA-512 前 12 位；旧提交的 12 位数字编号继续可用。

### 题单与比赛

- **两种题单模式**：自由练习、模拟考试（可设开始 / 结束时间、题目列表、计分方式、封榜提前分钟数）。
- **两种计分**：ACM 罚时制（首次 AC 分钟偏移 + 首次 AC 前非 CE 失败 × 20 分钟）；按测试点计分（可取部分分、取最好成绩求和）。
- **比赛增强**：WebSocket 实时榜单（提交后无需手动刷新）、澄清（提问 / 回答 / 公告）、虚拟参赛（从当前时刻重新计时并标注「虚拟」）、气球统计（ACM 首次 AC 每题的彩色气球）。
- **答卷导出**：题单页可导出答卷 JSON（用户、每题代码、状态、分数、测试点结果、时间与内存）。

### 数据交换与运维

- **题目包**：单题或整库导出为 zip（题面、样例、测试点、特殊评判配置），支持导入与批量导入；仅接受 `.zip`，拒绝绝对路径与 `..`，单文件 ≤16 MB、整包 ≤64 MB，导入后仍走字段白名单校验。
- **题面分发**：整套题单 / 题库可导出**完整 A4 PDF**（浏览器打印另存）或题面包 zip（Markdown 题面 + 样例 + 测试点文件，供阅读存档、不可导回）。
- **重判**：单条重判，或按当前筛选批量重判最近 200 条，复用当前题目的测试点、分值与特殊评判。
- **站内通知**：判题完成、重判、导入结果等事件进入通知中心，含未读计数、一键已读与公告。
- **持久化**：`data/*.json` 原子写入，备份时直接复制 `data/` 目录即可。

### 编辑器与做题体验

- **编辑器内核**：VSCode 风格语法高亮（2026 浅色 / 深色主题）、简洁补全（关键字 / 变量 / 函数）、括号自动闭合、行注释切换、字号可调（12–24 px 且记忆选择）、KR / Allman 格式化下拉菜单。
- **模板与草稿**：每种语言独立代码模板；提交页 `Ctrl+S` 保存草稿。
- **自测**：可运行全部样例或输入自定义数据运行，不产生提交记录。

### 账号、权限与安全

- **多用户**：首次空库自动创建管理员 `user` / `user`；登录后可切换账户、修改密码、退出登录。
- **游客只读**：未登录可浏览题库、题面、题单与模板；提交、编辑、导入导出、提交记录、统计与设置需登录。
- **数据隔离**：提交、草稿、通知与考试成绩按账号隔离；题库 / 题单 / 代码模板全站共享。
- **会话安全**：`crypto.scrypt` 加盐哈希密码，会话只存内存，`HttpOnly` + `SameSite=Strict` Cookie 携带 7 天有效 token；除登录接口与访客只读 GET 外所有 `/api/*` 都要求有效会话。
- **部署边界**：服务默认只监听 `127.0.0.1`，禁止公网部署；局域网需自行补齐访问控制、防火墙与隔离措施（详见第 12 章与 `SECURITY.md`）。
- **数据安全**：访客读取题目时服务端剥离 `tests` 与 `specialJudge`；题目包导入不会绕过字段白名单。

### 统计与离线

- **统计**：个人解题数、AC 率、连续解题天数、近 30 天刷题量、按知识点 / 标签的 AC 率。
- **离线单文件版**：把 CSS、编辑器、全部前端逻辑、22 道基础题和默认题单内联为一个 HTML；可离线浏览、编辑题目、管理题单与统计，但**不能编译、运行、判题、自测或拉题**。

### 技术特性

- **零依赖**：纯 Node.js 原生模块（`http`、`fs`、`path`、`child_process`、`os`），无 npm 依赖、无前端框架、无构建步骤。
- **自研组件**：原生 JavaScript SPA（hash 路由）、代码编辑与高亮、Markdown 渲染、LaTeX→MathML、RFC 6455 WebSocket 子集、极简 ZIP 读写（基于内置 `zlib`）。
- **外部工具**：isolate、gcc / g++、python3、javac / java 需用户自行安装，清单见 `third-party.md`。
- **许可证**：GNU General Public License v3 或更高版本；版权声明为 `Copyright (C) 2026 OJqACM 项目作者`，分发前请改为自己的年份与名称。

### 已知限制

- **隔离范围**：isolate 仅支持 Debian / Ubuntu 系；Fedora、Arch、RHEL 等发行版判题使用本机进程，无文件系统与网络隔离（提交的程序可访问当前用户可访问的文件）。
- **Windows 耗时**：MinGW 冷启动带来额外开销，同一份程序在 Windows 上通常比 Linux 高 **5–50 ms**，属正常现象，不可跨平台横向比较耗时。
- **站外拉题（实验性）**：从洛谷 / 牛客 / 计蒜客 / VJudge 拉取题目与样例的功能经常失效，界面已标注「实验性」。
- **未实现功能**：子任务与依赖计分、多文件提交、seccomp 系统调用过滤、更细的角色权限、题解与讨论区、SQLite 迁移、PWA 与国际化等，均为后续提议（详见 README 第 14 章）。

### 安装与升级

- **环境**：Node.js 20 及以上（开发与测试版本 v26.13.1；自动读取 Cookie 建议 Node 22.5+）；判题需要本机已装 gcc / g++ / python3 / javac。
- **启动**：Windows 双击 `start-local.bat`，Linux / macOS / Git Bash 运行 `./start-local.sh`；默认地址 `http://localhost:28500`，默认账号 `user` / `user`。
- **升级**：替换代码后重启服务即可，运行时数据在 `data/`（`runs/` 为判题临时目录）；升级前建议备份 `data/` 与 `data/uploads/`。