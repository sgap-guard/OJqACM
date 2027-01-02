# OJqACM · 本地 Online Judge

<p align="center">
  <img src="public/favicon.ico" alt="OJqACM logo" width="112" height="112">
</p>

一个零依赖的本地 Online Judge：Node.js 原生 HTTP 服务 + 自研代码编辑器内核 + 离线单文件版本。
支持 36 种编程语言（C(gcc)/C++(g++)、Python 为必装；C(clang)/C++(clang++) 等其余语言只检测），在线判题、多用户账号、题单与模拟考试、个人统计、题目 Markdown 编辑，并带 ACM 彩带庆祝效果。

- 在线版：Windows 推荐 WSL2；原生 Windows 用 `start-local.bat`，Linux / WSL / macOS / Git Bash 用 `./start-local.sh`，或直接 `node server.js`；固定仅本机访问 `http://localhost:28500`。不想安装 Node 或想要原生窗口时，可改用下文桌面二进制包；Node 运行版也已打包为 `OJqACM-x.x.x-node.zip`，见「桌面端安装与分发」
- 桌面端（Windows / Linux）：Go + Wails 原生窗口应用，后端已编译进软件本体，无需安装 Node；Windows 提供便携 zip 与 NSIS 安装包，Linux 提供 AppImage / deb / rpm / tar.gz，安装与许可合规见「桌面端安装与分发」；暂不提供 macOS 二进制
- 离线版：`dist/OJqACM-offline.html`，双击即可浏览/编辑，不判题
- 不需要 `npm install`，只需要 Node.js 和本机编译器
- 许可证：**GPL-3.0-or-later**，全文见 [`LICENSE`](LICENSE)；第三方组件与版权归属见 [`third-party.md`](third-party.md)，各依赖许可证原文见 [`THIRD_PARTY_NOTICE`](THIRD_PARTY_NOTICE)

> **服务管理速查**：Windows 推荐在 WSL 内运行 `./start-local.sh`；原生 Windows 双击 `start-local.bat`。停止用 `./stop.sh`（WSL / Linux / macOS / Git Bash）或 `stop.bat`（原生 Windows），**一次性结束全部服务**。服务默认只监听 `127.0.0.1`；局域网需自行修改监听并承担全部风险，禁止部署到公网。详见第 3 节与 [SECURITY.md](./SECURITY.md)。

---

## 名字的含义

**OJqACM** 可以拆成 `OJ` + `q` + `ACM`：

- **OJ**：Online Judge，在线判题系统；
- **ACM**：ACM 程序设计竞赛（现 ICPC 的旧称 / 俗称），项目里的 ACM 罚时、首次 AC 气球和彩带都来自这套赛制；
- **q**：刷题卡住时下意识敲出来的那个字符，也代表 **quick**（快速验证想法）、**quest**（把题当成一次探索）、**question**（不断追问为什么）、**quiet**（安静地坐下来把题做完）。

`q` 放在正中间，是因为它属于每一个做题的人：**题单得自己加入**。项目只提供题库、题单、判题与统计这些工具，不会替你决定练什么；把题目加进题单，`q` 才会从“卡住”变成“敲下去”。

---

## 项目性质与维护说明（vibe coding / AI 生成）

**这是一个 vibe coding 项目。** 产品方向、功能取舍、验收标准和测试反馈由维护者提供，代码、文档、题面模板、测试脚本与界面文案在 AI 辅助下生成；维护者不是逐行手写全部实现的人。

“vibe coding”在这里描述的是一种开发方式，不是质量保证。AI 生成内容可能包含错误、遗漏、过时信息或不安全的实现；维护者的测试只能覆盖已经记录的场景。部署者仍应阅读 [README](./README.md)、[Release Notes](./RELEASE_NOTES.md)、[SECURITY.md](./SECURITY.md) 与源码，自行复核权限、监听地址、判题隔离、外部题源与数据备份。

因此，除本 README 已说明的功能、限制、许可与实测结果外，本项目不构成任何其他问题、承诺或保证。判题会编译并执行提交的代码，使用前请按第 12 章的安全说明自行审查、测试并承担相应风险。

### 内置字体版权

项目优先使用 WOFF2。当前内置的拉丁子集位于 [public/fonts](public/fonts)，中文缺字时回退界面 sans-serif 字体：

| 字体 | 来源 / 许可 | 分发方式 |
| --- | --- | --- |
| `Noto Sans Mono` | Google Fonts / SIL OFL 1.1 | WOFF2 拉丁子集 |
| `Source Code Pro` | Google Fonts / SIL OFL 1.1 | WOFF2 拉丁子集 |
| `JetBrains Mono` | JetBrains / SIL OFL 1.1 | WOFF2 拉丁子集 |
| `Fira Code` | Fira Code contributors / SIL OFL 1.1 | WOFF2 拉丁子集 |
| `Cascadia Code` | Microsoft / SIL OFL 1.1 | WOFF2 拉丁子集 |
| `Monaspace Neon` | GitHub Next / SIL OFL 1.1 | WOFF2 拉丁子集 |
| `Noto Sans Mono CJK` | Google / SIL OFL 1.1 | 使用本机系统字体，不随仓库分发 |
| `Consolas` | Microsoft | 使用本机系统字体，不随仓库分发 |
| `Menlo` | Apple | 使用本机系统字体，不随仓库分发 |
| `Monaco` | Apple | 使用本机系统字体，不随仓库分发 |
| `Courier New` | Monotype / Microsoft | 使用本机系统字体，不随仓库分发 |
| `Cascadia Next` | Microsoft | 本机字体优先，缺失时回退 Cascadia Code；不随仓库分发 |

字体名称与版权归各自作者/组织所有；本项目仅按其许可证分发上述开源字体子集。完整来源、版权与许可见 [public/fonts/README.md](public/fonts/README.md)，SIL OFL 1.1 全文见 [public/fonts/OFL-1.1.txt](public/fonts/OFL-1.1.txt)。

### 界面材质与配色（实验性）

- “亚克力”（也写作“亚布力”）和“液态玻璃”仍是实验性视觉模式，不保证在所有浏览器、主题、缩放比例、移动端或任意壁纸上完美渲染。可能出现局部不透明、模糊过重、对比度不足或透明遗漏。
- 最适合的文字与界面配色取决于壁纸的明暗、主题、显示器、内容密度和对比度。预设颜色只是起点，不代表最终效果；通常需要多次调色才能找到合适的组合。
- 默认模式的透明度、壁纸本身和字体渲染也会互相影响；正式发布前请在目标浏览器与目标壁纸上实际检查。

## 安全边界与社区协作

> **重要声明：请务必阅读**
>
> - 本项目由 **AI 全程生成**，包括代码、题面、测试数据、脚本、界面和文档；AI 生成内容可能存在错误、遗漏或不安全的实现。
> - **只能运行你自己信任的代码。** 判题会编译并执行提交内容，不能把本项目当作运行恶意代码的安全沙箱。
> - 默认只应在本机运行。若自行修改监听地址用于局域网，网络隔离、访问控制、防火墙、备份和审计均由部署者负责；维护者不保证局域网部署的安全性、稳定性或可行性。
> - **禁止将本项目部署到公网。** 维护者不提供服务器、托管或公网部署方案，也不对公网部署负责。
> - 因错误部署到公网、运行危险或恶意代码、修改监听地址、关闭安全限制或泄露数据造成的任何直接或间接损失，**项目维护者不承担任何责任**。

- 安全策略与漏洞报告：[SECURITY.md](SECURITY.md)
- 贡献指南：[CONTRIBUTING.md](CONTRIBUTING.md)
- 行为准则：[CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- 支持范围：[SUPPORT.md](SUPPORT.md)

**本项目只接受 AtomGit 平台上的 Issue 和 PR：<https://atomgit.com/sgap_guard/OJqACM>。

Gitee、GitHub 等其他平台提交的 Issue/PR 不纳入处理范围，可能被忽略。** 安全问题不要开公开 Issue，请先按 `SECURITY.md` 通过私密渠道联系维护者。

---

## 桌面端安装与分发（Windows / Linux）

桌面端位于 [`desktop/`](desktop/)，使用 **Go + Wails v2** 构建：后端（HTTP 服务、判题、账号、存储等）编译进可执行文件本体，**运行时不依赖 Node.js**；前端仍为 `public/` 原样嵌入。当前版本 **1.5.3**，仅提供 **Windows x64** 与 **Linux x86_64**，**暂不提供 macOS 二进制分发**（macOS 用户可在源码目录按第 3 节使用 Node 在线版）。M3 其余后端 API（AI 编题、题目/题单写操作与导入导出、个人资料导入导出、题目澄清、Cookie 与站外拉题）已迁移到 Go 后端，详见 [`desktop/README.md`](desktop/README.md)；桌面端固定监听 `127.0.0.1:28500`，Windows 任务栏图标右键可「打开主界面」或「退出服务」，关闭窗口会提示驻留任务栏或退出。已知差异：未知 `/api/*` 路径桌面端返回 501 兜底（Node 为 404），站外拉题尚未逐站联网验证，本次已完成 1.5.3 的 Windows、Linux 与 Node 分发包构建。

构建产物位于 `desktop/build/dist/`，文件名如下（`1.5.0`起）：

| 平台 | 分发包 | 用途 |
| --- | --- | --- |
| Windows x64 | `OJqACM-x.x.x-windows-amd64-portable.zip` | 便携版，解压即用 |
| Windows x64 | `OJqACM-x.x.x-windows-amd64-setup.exe` | NSIS 安装包（当前用户安装，无需管理员） |
| Linux x86_64 | `OJqACM-x.x.x-linux-x86_64.AppImage` | 单文件可执行（系统需有 GTK3 + WebKitGTK 4.1） |
| Linux x86_64 | `ojqacm-x.x.x_amd64.deb` | Debian / Ubuntu 系安装包 |
| Linux x86_64 | `ojqacm-x.x.x-1.x86_64.rpm` | Fedora / RHEL 系安装包 |
| Linux x86_64 | `OJqACM-x.x.x-linux-amd64.tar.gz` | 便携压缩包，含可执行文件与桌面集成文件 |
| Windows / Linux | `OJqACM-x.x.x-node.zip` | Node 运行版 zip（需本机 Node.js，双端共用，见下文） |

上述 6 个桌面二进制包均包含 `LICENSE`、`THIRD_PARTY_NOTICE`、`THIRD_PARTY_NOTICE_GO.md`、`third-party.md` 与 `SOURCE.txt`（Linux 包位于 `/usr/share/doc/ojqacm/`，Windows 安装包位于安装目录的 `licenses\` 或压缩包根目录）；Node 运行版 zip 仅随附 `LICENSE`（以及 `public/fonts/` 内字体许可说明），不含其余桌面通知文件。校验值见 `SHA256SUMS-windows.txt`、`SHA256SUMS-linux.txt` 与 `SHA256SUMS-node.txt`。许可与源码提供义务见第 16 章「桌面端分发包的许可与源码提供」。

### 两种使用方式与 Node 运行版 zip

除桌面二进制包外，也可以继续使用原来的 Node 版本（浏览器访问 `http://localhost:<端口>`）。该版本已打包为 **`OJqACM-x.x.x-node.zip`**（位于 `desktop/build/dist/`），Windows / Linux 双端共用同一个 zip；它**不内置 Go 后端与原生窗口**，需要按第 3 节先安装 Node.js。

#### 想提前体验新功能

如果希望在正式发布前体验仓库中的新功能，建议按以下顺序操作：

1. **先导出信息**：在当前使用的版本中进入「设置 → 个人信息备份」，导出 JSON 备份。备份包含当前账号的提交、个人题单、私有导入题目、草稿与题单进度，不包含密码、会话和 AI API Key。
2. **从仓库 clone 最新源码**：

   ```bash
   git clone https://atomgit.com/sgap_guard/OJqACM.git
   cd OJqACM
   ```

3. **用 Node 运行服务**（需要 Node.js 20+）：

   ```bash
   node server.js
   ```

   也可以使用 `./start-local.sh`（Linux / WSL / macOS / Git Bash）或 `start-local.bat`（Windows），然后访问 `http://localhost:28500`。启动后在新版本中导入第 1 步导出的 JSON；导入为合并模式，不会覆盖已有数据。

提前体验版来自仓库当前源码，可能尚未经过正式发布验证；升级前请保留导出备份和原 `data/` 目录。

- **压缩包只保留双端运行所需文件**：`server.js`、`lib/`、`public/`、`start-local.bat`、`start-local.sh`、`stop.bat`、`stop.sh`、`stop.ps1`、`tools/isolate-setup.sh`；另外保留 `LICENSE` 与 `public/fonts/` 内的字体许可说明。**不包含** `data/`、`desktop/`、`build-offline.js`、根目录的 README / CONTRIBUTING / SECURITY / RELEASE_NOTES / third-party.md / THIRD_PARTY_NOTICE_GO.md 等文档。
- **Windows**：解压后双击 `start-local.bat`（或在该目录执行 `node server.js`）。
- **Linux / WSL / Git Bash / macOS**：执行 `./start-local.sh`（或 `node server.js`）；停止用 `./stop.sh` 或 `stop.bat`。
- 数据首次启动时自动生成在解压目录的 `data/`；监听 `127.0.0.1:28500`（`PORT` 可覆盖）；判题、隔离沙箱与语言环境同第 3、5、12 章。
- **与桌面二进制的区别**：Node 版依赖本机 Node.js，用浏览器使用；桌面端不需要 Node，直接以原生窗口运行，数据默认在系统配置目录，可用 `OJQ_DATA_DIR` 指向 Node 版 `data/` 共用题库与账号数据。
- 打包脚本：`python tools/package-node-zip.py`（输出 `desktop/build/dist/OJqACM-x.x.x-node.zip` 与 `SHA256SUMS-node.txt`，`.sh` 保留 0755 可执行权限）。

### 桌面端通用说明

- **不需要安装 Node.js**；编译器、解释器与 isolate 仍不随包分发，需按第 3 节自行安装（C / C++ / Python 为必装）。
- 数据目录：Windows `%APPDATA%\OJqACM\data`，Linux `~/.config/OJqACM/data`；可用环境变量 `OJQ_DATA_DIR` 指向已有 Node 版 `data/` 复用数据。Windows 的 WebView 缓存默认在 `%APPDATA%\OJqACM\webview`（`OJQ_WEBVIEW_DATA` 覆盖）。
- 服务只监听 `127.0.0.1`，默认端口 `28500`，可用 `OJQ_PORT` 覆盖；单实例锁为 `com.sgap.ojqacm`。
- 判题后端：Windows 默认本机进程；Linux（Debian / Ubuntu 系）检测到 isolate 且 cgroup 可用时自动使用 isolate 沙箱，其余发行版使用本机进程；原生 Windows 可选 WSL2 isolate（需自行安装 WSL2 与 isolate，并设置 `OJQ_SANDBOX=wsl`）。

### Windows 安装与使用

要求：Windows 10/11 x64；WebView2 Runtime（Windows 11 自带，Windows 10 缺失时由 NSIS 安装包自动引导安装）。当前二进制未做代码签名，首次运行可能出现 SmartScreen 提示，请确认来源后选择「更多信息 → 仍要运行」。

**便携版 zip**：解压 `OJqACM-x.x.x-windows-amd64-portable.zip`，双击目录内 `OJqACM.exe` 即可运行；不写系统目录，删除解压目录即可移除程序。

**NSIS 安装包**：
- 双击 `OJqACM-x.x.x-windows-amd64-setup.exe`，按向导安装（向导含 GPL 许可证页）；当前用户安装到 `%LOCALAPPDATA%\Programs\OJqACM`，**无需管理员权限**，创建桌面与开始菜单快捷方式。
- 静默安装：`OJqACM-x.x.x-windows-amd64-setup.exe /S`；自定义目录：`OJqACM-x.x.x-windows-amd64-setup.exe /S /D=D:\Apps\OJqACM`（`/D=` 必须是最后一个参数）。
- 卸载：Windows「设置 → 应用」中卸载，或运行安装目录内 `uninstall.exe`（静默 `/S`）；卸载只删除程序和快捷方式，**保留** `%APPDATA%\OJqACM` 中的用户数据与题面附件。

### Linux 安装与使用

要求：x86_64；GTK 3 与 WebKitGTK 4.1 运行库：

```bash
# Debian / Ubuntu
sudo apt update
sudo apt install -y libgtk-3-0 libwebkit2gtk-4.1-0
# Fedora
sudo dnf install -y gtk3 webkit2gtk4.1
```

Wayland 桌面可以运行，但窗口位置可能由合成器决定，中文输入法（fcitx5 / ibus）与分数缩放建议实机确认；如遇兼容问题可用 `GDK_BACKEND=x11` 回退到 X11。

- **deb**：`sudo apt install ./ojqacm_x.x.x_amd64.deb`（自动安装依赖；等价于 `sudo dpkg -i` 后补依赖）。安装后从应用菜单启动或执行 `ojqacm`；卸载用 `sudo apt remove ojqacm`。文档位于 `/usr/share/doc/ojqacm/`。
- **rpm**：`sudo dnf install ./ojqacm-x.x.x-1.x86_64.rpm`（或 `sudo rpm -Uvh ...`）。安装后执行 `ojqacm`；卸载用 `sudo dnf remove ojqacm`。依赖 `gtk3` 与 `webkit2gtk4.1`，文档位于 `/usr/share/doc/ojqacm/`。
- **AppImage**：`chmod +x OJqACM-x.x.x-linux-x86_64.AppImage && ./OJqACM-x.x.x-linux-x86_64.AppImage`。AppImage 不内置 GTK / WebKit，需系统已安装上述运行库；若系统无 FUSE，可执行 `./OJqACM-x.x.x-linux-x86_64.AppImage --appimage-extract-and-run`，或配合 AppImageLauncher 做桌面集成。
- **tar.gz**：`tar -xzf OJqACM-x.x.x-linux-amd64.tar.gz && cd OJqACM-x.x.x-linux-amd64 && ./ojqacm`。可选桌面集成：

```bash
mkdir -p ~/.local/bin ~/.local/share/applications ~/.local/share/icons/hicolor/256x256/apps
cp ojqacm ~/.local/bin/
cp ojqacm.desktop ~/.local/share/applications/
cp ojqacm.png ~/.local/share/icons/hicolor/256x256/apps/
```

- Linux 上 Debian / Ubuntu 系启用 isolate 沙箱见 12.3；Fedora / Arch 等没有本项目支持的 isolate 安装路径，自动使用本机进程。

### 从源码构建分发包

- **Windows**：需 Go 1.26+、Wails CLI v2.17.6（`go install github.com/wailsapp/wails/v2/cmd/wails@v2.17.6`）与 NSIS 3（`makensis` 在 PATH，默认安装于 `C:\Program Files (x86)\NSIS`）。在 PowerShell 执行 `powershell -NoProfile -ExecutionPolicy Bypass -File desktop\scripts\package-windows.ps1`，生成 portable zip 与 NSIS 安装包。安装界面由 `desktop/build/windows/installer/project.nsi` 自定义（中文界面、许可证页、随包许可文件、当前用户安装）。
- **Linux**：在 Linux 或 WSL2（Ubuntu 26.04 实测）执行 `bash desktop/scripts/package-linux.sh`。需 Go 1.26+、gcc、pkg-config、`libgtk-3-dev`、`libwebkit2gtk-4.1-dev`、`dpkg-deb`、`rpmbuild` 与 curl；首次会从 `https://github.com/AppImage/AppImageKit/releases/download/continuous/appimagetool-x86_64.AppImage` 下载 appimagetool 到 `.work/tools/`（可用 `APPIMAGETOOL` 指定本地文件）。
- 两个脚本都会先执行 `go run scripts/sync-public.go` 同步 `public/` 与种子数据，产物输出到 `desktop/build/dist/`，并生成 `SHA256SUMS-windows.txt` / `SHA256SUMS-linux.txt`。
- **Node 运行版 zip**：在仓库根目录执行 `python tools/package-node-zip.py`，输出 `desktop/build/dist/OJqACM-x.x.x-node.zip` 与 `SHA256SUMS-node.txt`（仅收集运行文件，排除 `data/`、`desktop/` 与上层文档；`.sh` 保持可执行权限）。

---

## 1. 功能一览

- **题库 / 题单 / 考试**：紧凑表格展示 编号 / 题目 / 首页所选语言状态（最多 8 个）/ 运行时间 / 内存 / 最后一次提交时间 / 提交代码；编号、题目、提交列固定，语言列可左右滑动。首页、题单详情和模拟考试共用设置页选择的语言列（最多 8 个），最后提交时间列始终保留。
- **分页与分类搜索**：首页题库、题单详情与模拟考试均支持每页 10 / 20 / 50 / 100 / 200 条，底部提供首页、上一页、下一页、末页和快速跳页；顶部搜索框或 `/` 键打开分类搜索弹窗，可按来源、标签、知识点、难度筛选并直接跳转题目。
- **判题语言**：`C(gcc)`、`C++(g++)`、`C(clang)`、`C++(clang++)`、`Python3`、`Java`、`PyPy3`、`C#`、`Kotlin`、`Scala`、`Go`、`Rust`、`Swift`、`Objective-C`、`D`、`Pascal`、`Ruby`、`PHP`、`JavaScript`、`TypeScript`、`Racket`、`Common Lisp`、 `Haskell`、 `OCaml`、 `Lua`、 `Perl`、 `AWK`、 `Octave`、 `R`、 `Ada`、 `Nim`、 `Prolog`、 `Mono`、 `Crystal`、 	`Vala`、 `汇编`，共 36 种；每种独立记录 AC 状态。`C(gcc)`/`C++(g++)`/`Python3` 为必装，C(clang)/C++(clang++) 等其余语言只检测不强制；新增语言走本机进程（isolate 覆盖原有编译器组合）。四门 C/C++ 提交旁边提供 O2 优化开关。
- **提交状态**：`AC`、`WA`、`PE`、`CE`、`RE`、`TLE`、`MLE`、`OLE`、`SE`，共 9 种。

|代码|解释|代码|解释|
|:--:|:--:|:--:|:--:|
|`AC`|Accepted，答案正确|`WA`|Wrong Answer，答案错误|
|`PE`|Presentation Error，格式错误|`CE`|Compilation Error，编译错误|
|`RE`|Runtime Error，运行时错误|`TLE`|Time Limit Exceeded，超时 |
|`MLE`|Memory Limit Exceeded，内存超限|`OLE`|Output Limit Exceeded，输出超限|
|`SE`|System Error，系统错误|

- **宽松比对**（默认）：忽略 CRLF 差异、每行末尾空格、文件末尾多余空行；若内容等价但排版不同则判 PE；否则 WA 并展示首个不同行的对比。题目可开启“严格比对”。
- **自测**：运行全部样例，或输入自定义数据运行，不产生提交记录。提交结果为 TLE / MLE / OLE 时会弹窗提示超时、内存或输出超限，并附判题器信息。
- **富文本题目**：Markdown 渲染（标题、列表、表格、引用、代码块等），支持标签 / 知识点 / 来源。
- **多组样例与测试点**：本地题目可维护多组样例（展示用）与测试点（判题用），每个测试点可设分值。
- **作题导航**：题目页顶部提供「上一题 / 下一题」，按当前题单顺序切换；从题库直接进入时按题库顺序切换，首尾题显示为禁用状态。
- **特殊评判（Special Judge）**：题目可切换为特殊评判——按浮点误差比较，或运行自定义校验器（C / C++ / Python），用于多解题、构造题与实数答案题，详见 5.4。
- **题目包导入导出**：单题或整库导出为 zip（题面、样例、测试点、特殊评判配置），可从 zip 导入，支持批量，详见 6.4。
- **题面分发导出**：整套题单/题库可导出为 **完整 A4 PDF**（浏览器打印另存），或导出 **题面包 zip**（Markdown 题面 + 样例 + 测试点文件），详见 6.4 与 6.8。
- **重判（Rejudge）**：单条或按当前筛选批量重判，复用当前题目的测试点、分值与特殊评判配置，详见 6.5。
- **通知中心**：判题完成、重判、导入结果等事件进入站内通知，含未读计数、一键已读与公告，详见 6.6。
- **判题执行**：**WSL / Debian / Ubuntu 上检测到 isolate 可用时固定使用 isolate 沙箱**——编译与运行都在沙箱内（无网络、只读系统目录、看不到本机文件，时间 / 内存 / 进程数由 cgroup 硬限制）；**原生 Windows、其他 Linux 发行版以及 isolate 未安装/不可用时才使用本机进程**。设置页只显示状态和「重新检测 isolate」，不提供 auto / local 切换，详见 5.3 与第 12 节。
- **比赛增强**：WebSocket 实时榜单（提交后排行榜无需手动刷新）、澄清（提问 / 回答 / 公告）、虚拟参赛（从当前时刻重新计时并标注「虚拟」）、气球统计（ACM 首次 AC 每题的彩色气球），详见 6.7。
- **题面增强**：LaTeX 数学公式（`$...$` 行内、`$$...$$` 块级，自研 LaTeX→MathML，浏览器原生渲染，无 CDN 依赖）、图片上传（编辑页一键上传并插入 Markdown）、PDF 导出（单题或整套题单，浏览器打印生成 A4 题面），详见 6.8。
- **难度指数**：每道题可设置 0–5 星难度，5 星为最难，0 星表示最简单/未设置；添加或编辑题目时为可选项目，题目列表与详情页显示星标。
- **AI 编题与 AI 测试点（实验性 / 可选）**：添加题目页可按方向与 0–5 星难度调用豆包、千问、元宝、DeepSeek、千帆或 Kimi 生成题面、样例和 20 个测试点，并先运行参考程序验证；题目页与编辑页也可手动点击「AI 生成测试」，为当前题目生成 20 个测试点并验证。**这是可选操作，不点击不会影响题目保存**；生成时会显示进度，失败会显示错误，不会静默无响应，也不会填入未验证数据。设置页按用户独立配置模型、BaseURL、Key 与温度，Key 用 AES-GCM 加密保存，主密钥来自 `OJ_AI_MASTER_KEY` 或 `data/ai-master.key`。管理员可在设置页给普通用户授权。
- **题单 / 考试**：自由练习或模拟考试；内置「基本算法与拔高算法（40 题）」题单，覆盖排序、前缀和、二分、动态规划、图论、莫队、BFS/DFS、记忆化搜索、最小生成树、红黑树、面向对象与数位 DP 等；每题 20 个测试点、每个 5 分；ACM 罚时制或按测试点计分；可配置封榜；可导出考生答卷 JSON；可在题单页从 PTA / 牛客 / 洛谷 / VJudge 导入整份题单/考试。
- **题库批量管理**：题库表格支持勾选题目，批量删除、加入现有题单，或创建新题单并加入；题单内题目顺序按选择顺序追加。
- **题库 / 题单 / 考试语言列**：设置 →「题库 / 题单 / 考试语言列（最多 8 个）」勾选并保存；设置同时作用于首页题库、题单详情和模拟考试表格的语言列，题目详情、提交页和设置页仍支持全部 36 门语言。
- **站点图标**：`public/favicon.ico` 为多尺寸 ICO，浏览器标签页与本地收藏使用同一图标；离线单文件版在构建时以 data URI 内联。
- **编辑器**：VSCode 风格高亮（2026 浅色 / 深色）、设置页可配置 Tab 长度、默认编辑模式（普通 / Vim / Emacs）、全局代码字体、字号、默认格式化、壁纸背景（全页固定显示，代码框也使用同一张壁纸）、可折叠代码大纲（`struct`/`class` 字段、全局变量、函数 / 类，按包含关系树形折叠，点击跳行）、主要语言补全（`C`/`C++`/`Python`/`Java`/`Go` 的关键字、类型、标准库 / 内置函数、容器与字符串方法、常用比赛代码片段、同文件标识符；其余语言使用通用高亮回退）、括号自动闭合、行首 Tab 跳到首个非空白位置、缩进区 Backspace 按设置页 Tab 长度对齐删除、行注释切换。
- **模板与草稿**：每种语言独立代码模板；提交页 Ctrl+S 保存草稿。
- **统计**：个人解题数、AC 率、连续解题天数、近 30 天刷题量、按知识点/标签的 AC 率。
- **站外拉题（实验性）**：尝试从 洛谷 / 牛客 / 计蒜客 / VJudge / 拼题A PTA 拉取题目与样例，支持手动 Cookie / Token 和自动读取浏览器 Cookie。**该功能经常失效**，界面上已明确标注“实验性”。
- **离线单文件版**：把 CSS、编辑器、全部前端逻辑、62 道题（22 道基础 + 40 道算法）和默认题单内联为一个 HTML；离线可浏览、编辑题目、管理题单和统计，但不可判题。
- **多用户账号与游客只读**：默认账号 `user` / `user`；未登录访客可直接浏览题库、题面与题单（含题单内题目链接），提交、编辑、导入导出、提交记录、统计与设置需要登录。登录后右上角可切换账户、修改密码、退出登录；提交、草稿、通知与考试成绩按账号隔离，内置题库 / 默认题单 / 代码模板全站共享，外部导入的题单和题目为个人私有（仅 owner 与管理员可见）。详见第 8 章。
- **个人信息导入导出**：设置页可把当前账号的做题提交、个人题单、私有导入题目、草稿与题单进度导出为 JSON，并可在另一账号/另一台机器合并导入；导入不覆盖已有数据，不包含密码、会话和 AI API Key。详见 8 章与 11 章。

---

## 2. 目录结构

```
D:\OJqACM
├─ server.js               # HTTP 服务入口（端口 28500）
├─ start-local.bat         # Windows 启动（仅本机 127.0.0.1）
├─ start-local.sh          # Linux / macOS / Git Bash 启动（仅本机）
├─ stop.bat                # Windows 停止全部服务
├─ stop.sh                 # Linux / macOS / Git Bash 停止全部服务
├─ stop.ps1                # 停止逻辑的 PowerShell 实现（由上面两个调用）
├─ build-offline.js        # 生成 dist/OJqACM-offline.html
├─ LICENSE                 # GNU GPL v3 全文（本项目许可证，未改写条款）
├─ THIRD_PARTY_NOTICE      # 第三方依赖许可证原文
├─ THIRD_PARTY_NOTICE_GO.md # 桌面端 Go 依赖许可证原文
├─ desktop/                # 桌面端（Go + Wails）：源码、打包脚本与构建资源（见 desktop/README.md）
├─ third-party.md          # 第三方组件与版权清单（运行时依赖 / 未使用的库 / 版权归属）
├─ tools/
│  └─ isolate-setup.sh     # Debian / Ubuntu 安装 isolate 沙箱（安装/修复需 sudo，见 12.3）
├─ public/
│  ├─ index.html
│  ├─ favicon.ico          # 站点图标（多尺寸 ICO）
│  ├─ style.css
│  ├─ editor.js            # 自研编辑器内核（高亮 / 补全 / 格式化）
│  ├─ latex.js             # 自研 LaTeX 子集 → MathML（公式渲染，零依赖）
│  ├─ app.js               # 核心状态、Markdown / 公式、打印视图、API、路由、彩带等
│  ├─ views-problems.js    # 题库、提交列表、提交详情
│  ├─ views-problem.js     # 题目详情、提交、添加/编辑题目
│  ├─ views-exam.js        # 题单与考试、排行榜、答卷导出
│  └─ views-misc.js        # 统计、设置
├─ lib/
│  ├─ env.js               # 编译器/标准探测
│  ├─ languages.js         # 36 门语言元数据（名称、扩展名、必装、路径键、时间倍率）
│  ├─ judge.js             # 编译运行调度、后端分流（isolate / 本机）、结果比对、特殊评判汇总
│  ├─ isolate.js           # isolate 沙箱执行层（仅 Linux：探测、box 池、沙箱内编译运行、meta 解析）
│  ├─ spj.js               # 特殊评判（浮点误差比较 / 自定义校验器）
│  ├─ zip.js               # 极简 ZIP 读写（零依赖，基于 Node 内置 zlib）
│  ├─ transfer.js          # 题目包导入导出（结构化 JSON，可回导）
│  ├─ statements.js        # 题面包导出（Markdown 题面 + 样例 / 测试点文件）
│  ├─ users.js             # 账号与会话（scrypt 密码哈希、HttpOnly Cookie）
│  ├─ notify.js            # 站内通知（事件通知与公告）
│  ├─ external.js          # 站外题目抓取（实验性）
│  ├─ seed.js              # 62 题种子、两个默认题单与模板
│  ├─ seed-problems.json   # A0001–A0022 的题面、样例与测试点
│  ├─ seed-lists.json      # 默认题单 S0001
│  ├─ seed-algorithm-problems.json  # B0001–B0040 基本/拔高算法题（800 个测试点，每题 20 个）
│  ├─ seed-algorithm-lists.json     # 算法题单 S0002
│  └─ store.js             # JSON 持久化（首次启动 / 旧种子迁移）
├─ data/                   # 运行时数据（首次启动自动创建；含 users.json 账号）
└─ dist/OJqACM-offline.html
```

---

## 3. 快速开始

### 3.0 Windows 用户：推荐 WSL（Ubuntu 26.04.1）

Windows 上优先使用 WSL2，按原生 Ubuntu 的方式安装和判题：这样可以直接使用 isolate，避免原生 Windows 没有文件系统 / 网络隔离的问题。**原生 Windows 只在无法使用 WSL 时作为备选**（见 3.1.2.3），没有 isolate。本节只增加 Windows 的入口，原生 Linux 的安装、启动脚本与 isolate 方案保持原样。

#### 3.0.1 从 GitHub 安装 WSL

1. 打开 <https://github.com/microsoft/WSL/releases/latest>。
2. 下载当前版本的 `wsl.<版本>.x64.msi`（ARM64 电脑选 `arm64` 包），双击安装。
3. 安装完成后重启 Windows；在 PowerShell 执行 `wsl --version`，应显示 WSL 2.x。

> **不要**在终端直接执行 `wsl --install` 来部署：它会在线拉取组件，国内网络经常极慢甚至失败。用 GitHub 的 MSI 安装包先装好 WSL 本身，再用下面的 `.wsl` 镜像部署 Ubuntu。

#### 3.0.2 从南大镜像部署 Ubuntu 26.04.1

下载南大镜像的 WSL 镜像（AMD64）：

<https://mirrors.nju.edu.cn/ubuntu-releases/26.04/ubuntu-26.04.1-wsl-amd64.wsl>

下载后双击即可安装；也可以在 PowerShell 中执行：

```powershell
cd $HOME\Downloads
wsl --install --from-file .\ubuntu-26.04.1-wsl-amd64.wsl
wsl -l -v
wsl -d Ubuntu-26.04
```

`wsl -l -v` 中的发行版名称可能是 `Ubuntu-26.04` 或 `Ubuntu`，以实际输出为准；若不是 `Ubuntu-26.04`，把最后一条命令的 `-d` 参数换成实际名称。进入 WSL 后执行 `id -un` / `whoami`，先判断当前身份：

- **普通用户名**：按普通 Ubuntu 操作即可，直接运行 `bash tools/isolate-setup.sh`，脚本会自动 `sudo`；不要为了安装先执行 `sudo su`。
- **root**：如果 WSL 登录就是 root，**不需要执行 `adduser`**，直接按 3.0.5 的四步手动安装 isolate，然后执行 `./start-local.sh`。root 启动只适合本机实验，不建议局域网/公网使用。
- **只能用 `sudo su` 才能取得 root**：可以执行 `sudo su`（或 `sudo -i`）完成需要 root 的系统级安装/检查。普通用户仍直接运行脚本；如果切到 root 后运行安装脚本，需显式传 `OJ_USER=<普通用户名>`，否则脚本会拒绝，并且**不要设置 `OJ_USER=root`**。

#### 3.0.3 切换为南大 Ubuntu 镜像源

先按南大镜像帮助页确认当前 Ubuntu 版本的写法：<https://help.mirrors.cernet.edu.cn/ubuntu/>。Ubuntu 22.04 及以后使用 `/etc/apt/sources.list.d/ubuntu.sources`（deb822 格式），执行：

```bash
sudo cp /etc/apt/sources.list.d/ubuntu.sources /etc/apt/sources.list.d/ubuntu.sources.bak 2>/dev/null || true
sudo sed -i \
  -e 's|http://archive.ubuntu.com/ubuntu|https://mirrors.nju.edu.cn/ubuntu|g' \
  -e 's|http://security.ubuntu.com/ubuntu|https://mirrors.nju.edu.cn/ubuntu|g' \
  /etc/apt/sources.list.d/ubuntu.sources 2>/dev/null || true
sudo sed -i \
  -e 's|http://archive.ubuntu.com/ubuntu|https://mirrors.nju.edu.cn/ubuntu|g' \
  -e 's|http://security.ubuntu.com/ubuntu|https://mirrors.nju.edu.cn/ubuntu|g' \
  /etc/apt/sources.list 2>/dev/null || true
sudo apt update
```

如果 `apt update` 报源地址或套件不存在，回到帮助页选择对应版本的配置，不要混用其他 Ubuntu 版本的源。

#### 3.0.4 安装编译工具

```bash
sudo apt update
sudo apt install -y build-essential gcc g++ gdb python3 python3-dev python3-pip \
  golang-go binutils libc6-dev ca-certificates-java openjdk-27-jdk
```

如果源内没有 `openjdk-27-jdk`，改用 `openjdk-21-jdk`，再按 3.1.2.2 补 JDK 27（如果需要）。项目会分别实测 `javac --release 17/21/25/27`，不可用的档位不会在页面上提供。

Node.js 按 3.1.1 的 Debian / Ubuntu 命令安装；如果 apt 的 `nodejs` 低于 20，使用同一节的二进制备选。

#### 3.0.5 安装 isolate（WSL root 直接手动；普通用户优先脚本）

- **WSL 登录就是 root**：**不要执行 `adduser`**。直接按下面的四步手动安装 isolate，完成后执行 `./start-local.sh` 即可；root 启动仅适合本机实验，不建议局域网/公网使用。
- **普通用户**：直接运行 `bash tools/isolate-setup.sh`，脚本会自动 `sudo`；这是推荐路径，不要先切到 root。
- **只能用 `sudo su` 取得 root**：可以用 `sudo su`（或 `sudo -i`）执行系统级安装/检查；如果此时运行脚本，显式传 `OJ_USER=<普通用户名>`，不要用 `OJ_USER=root`。

手动四步如下（root 下 `sudo` 可省略）：

```bash
# 1. 装依赖
sudo apt update
sudo apt install -y curl ca-certificates

# 2. 导入 ucw 签名 key
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://www.ucw.cz/isolate/debian/signing-key.asc | sudo tee /etc/apt/keyrings/isolate.asc >/dev/null
sudo chmod a+r /etc/apt/keyrings/isolate.asc

# 3. 写 deb822 源（Ubuntu 26.04 用 resolute-isolate；22.04/24.04 分别用 jammy-isolate/noble-isolate，其他Debian优先用trixie-isolate，若失败则用jammy-isolate或noble-isolate）
echo "Types: deb
URIs: http://www.ucw.cz/isolate/debian/
Suites: resolute-isolate
Components: main
Architectures: amd64
Signed-By: /etc/apt/keyrings/isolate.asc" | sudo tee /etc/apt/sources.list.d/isolate.sources

# 4. 更新并安装
sudo apt update
sudo apt install -y isolate
isolate --version
```

`isolate --version` 能输出 `The process isolator 2.x` 即安装成功。手动安装只完成“装包”；普通用户要执行 isolate，仍需完成 12.3 的 ACL / isolate 组授权。root 用户可直接执行 isolate，无需额外授权；如果之后改用普通用户运行，再执行 `sudo OJ_USER=<用户名> bash tools/isolate-setup.sh --repair` 补授权。

#### 3.0.6 启动服务

```bash
cd /path/to/OJqACM
chmod +x start-local.sh stop.sh
id -un          # WSL 登录即 root 时输出 root，也可以直接启动（仅本机实验）
./start-local.sh
```

Windows 浏览器打开 `http://localhost:28500`。WSL2 默认会把 Windows 的 `localhost` 转发到 WSL；服务启动后进入「设置 → 判题执行」，应显示 **isolate 沙箱已启用**，而不是本机进程。

> WSL 登录就是 root 时，不需要 `adduser`，按 3.0.5 手动安装 isolate 后可直接运行 `./start-local.sh`。root 会放大误操作与判题代码的风险，只建议本机实验；如果之后要长期使用，再创建普通用户并授权后运行。

### 3.1 环境要求

- Node.js：最低 **20**；开发与测试版本为 v26.13.1。自动读取浏览器 Cookie 的 `node:sqlite` 需要 Node 22.5+，不影响启动与判题。
- 编译器：C / C++ 同时支持 GCC（`gcc` / `g++`）与 Clang（`clang` / `clang++`），Python（Linux 为 `python3`）、Java（`javac` / `java`）；Go 与其他语言只检测。Clang 为可选安装；若路径不在默认位置，启动后在「设置 → 编译器路径」覆盖即可。
- **Clang 仅面向 Linux，x64 Windows 默认不可用**：项目不将 Clang 作为 x64 Windows 的判题编译选项；Windows 用户请使用 C(gcc) / C++(g++)。Clang 的 C/C++ 选项仅在 Linux（含 WSL）环境安装并启用后出现。
- Clang Linux 安装：Debian / Ubuntu 执行 `sudo apt install -y clang`；Fedora 执行 `sudo dnf install -y clang`。如需 LLVM 预编译安装包，可从南京大学镜像站下载：<https://mirrors.nju.edu.cn/github-release/llvm/llvm-project/LatestRelease>。未安装 Clang 时，C(gcc) 与 C++(g++) 仍可正常使用。
- 判题后端：
  - **WSL / Debian / Ubuntu**：isolate 可用时固定使用沙箱；未安装或不可用时回退本机进程。
  - **原生 Windows**：本机进程，只有超时、内存、输出大小与进程树限制，**没有**文件系统 / 网络隔离。
  - **macOS**：可浏览、编辑与启动服务，但无 isolate，判题走本机进程；`prlimit`、`/proc` 与进程树清理能力有限，未做完整实机回归。
  - **Fedora / Arch / RHEL**：没有本项目支持的 isolate 源，判题固定走本机进程。

### 3.1.1 安装 Node.js（Debian / Ubuntu / Fedora / 原生 Windows 备选）

先执行 `node -v`；已经输出 v20 或更高版本时跳过本节。Linux 优先用发行版官方源：

```bash
# Debian / Ubuntu
sudo apt update
sudo apt install -y nodejs npm ca-certificates

# Fedora
sudo dnf install -y nodejs npm ca-certificates
```

如果官方源的版本低于 20，再使用 Node 官方二进制（apt / dnf 只装对应的解压工具）：

```bash
# Debian / Ubuntu：sudo apt install -y curl xz-utils
# Fedora：        sudo dnf install -y curl xz
NODE_VERSION=v26.15.0
NODE_ARCH=x64          # ARM64 改为 arm64
MIRROR=https://mirrors.tuna.tsinghua.edu.cn/nodejs-release

cd /tmp
curl -fLO "$MIRROR/$NODE_VERSION/node-$NODE_VERSION-linux-$NODE_ARCH.tar.xz"
sudo mkdir -p /usr/local/lib/nodejs
sudo tar -xJf "node-$NODE_VERSION-linux-$NODE_ARCH.tar.xz" -C /usr/local/lib/nodejs
sudo ln -sfn "/usr/local/lib/nodejs/node-$NODE_VERSION-linux-$NODE_ARCH/bin/node" /usr/local/bin/node
sudo ln -sfn "/usr/local/lib/nodejs/node-$NODE_VERSION-linux-$NODE_ARCH/bin/npm" /usr/local/bin/npm
sudo ln -sfn "/usr/local/lib/nodejs/node-$NODE_VERSION-linux-$NODE_ARCH/bin/npx" /usr/local/bin/npx
hash -r
```

把镜像换成南大：`MIRROR=https://mirrors.nju.edu.cn/nodejs-release`。若 `command -v node` 仍指向旧路径，把 `/usr/local/bin` 放到 `PATH` 前面。原生 Windows 备选：从 <https://mirrors.tuna.tsinghua.edu.cn/nodejs-release/> 下载 `node-v26.15.0-x64.msi` 安装，保持 `Add to PATH` 勾选，重开终端。

验证：

```bash
node -v
npm -v
node -e "require('node:sqlite'); console.log('node:sqlite OK')"
```

`node -v` 至少 v20；`node:sqlite` 在 Node 20 / 22.0–22.4 不存在，只影响自动读取 Cookie，可手动粘贴 Cookie。

### 3.1.2 安装编译器、调试器、JDK 与 Python

判题实际调用 `gcc`、`g++`、`clang`、`clang++`、`python3`（原生 Windows 为 `python`）、`javac` / `java` 和 `go`；`gdb` 只用于本地调试，不参与判题。GCC 侧 C 支持 `-std=gnu23`、C++ 至少支持 `gnu++20`；Clang 侧 C 使用 `c23` / `c17` / `c11`、C++ 使用 `c++26` 至 `c++11`，均以 ISO 模式编译并附加 `-pedantic-errors`，禁用 GNU 扩展，且不允许使用 `<bits/stdc++.h>` 万能头。Python 使用源内最新版；Java 提供 17 / 21 / 25 / 27 四档，只有本机 `javac --release` 实测通过的档位才可用。

**Debian / Ubuntu / WSL：**

```bash
sudo apt update
sudo apt install -y build-essential gcc g++ gdb python3 python3-dev python3-pip golang-go binutils libc6-dev
sudo apt install -y ca-certificates-java openjdk-27-jdk
```

如果源内没有 `openjdk-27-jdk`，改用 `openjdk-21-jdk`，再按 3.1.2.2 补 JDK 27。

**Fedora：**

```bash
sudo dnf install -y gcc gcc-c++ gdb python3 python3-devel python3-pip golang binutils glibc-devel
sudo dnf install -y ca-certificates java-27-openjdk-devel   # 源内无 27 时改用 java-21-openjdk-devel
```

Fedora 上判题仍使用本机进程，不安装 isolate。

#### 3.1.2.1 统一检查

```bash
gcc --version | head -n1
g++ --version | head -n1
gdb --version | head -n1
python3 --version
javac -version
java -version
go version
```

C++ 标准按 `gnu++26` → `gnu++23` → `gnu++20` 自动降级；Java 在设置页分别显示 17 / 21 / 25 / 27 是否可用。

#### 3.1.2.2 Linux 版本不足时

Linux 直接使用发行版源内最新可用版本，**不要在服务器上编译 GCC、GDB、Python 或 OpenJDK**。如果 apt / dnf 的 JDK 低于 27，可使用 NJU 的 Linux x64 二进制包：

```bash
cd /tmp
curl -fLO "https://mirrors.nju.edu.cn/openjdk/27.0.1.1/openjdk-27.0.1.1_linux-x64_bin.tar.gz"
sudo tar -xzf "openjdk-27.0.1.1_linux-x64_bin.tar.gz" -C /usr/local
export PATH=/usr/local/jdk-27.0.1.1/bin:$PATH
javac -version
```

#### 3.1.2.3 原生 Windows 备选（不推荐）

仅当 WSL 无法使用时才使用本机方案；它没有 isolate，判题只能走本机进程。安装：

- MinGW-w64（gcc / g++ / gdb）：<https://mirrors.sdu.edu.cn/github-release/niXman_mingw-builds-binaries>，解压到 `D:\mingw64`。
- Python 3.15：<https://mirrors.nju.edu.cn/python/3.15.0/python-3.15.0-amd64.exe>，建议安装到 `D:\Program Files\Python315`。
- OpenJDK 27：<https://mirrors.nju.edu.cn/openjdk/27.0.1.1/openjdk-27.0.1.1_windows-x64_bin.zip>，解压到 `D:\Program Files\Java\jdk-27.0.1.1`。

在「此电脑 → 属性 → 高级系统设置 → 环境变量 → 系统变量 Path」中依次加入 `D:\mingw64\bin`、`D:\Program Files\Python315`、`D:\Program Files\Java\jdk-27.0.1.1\bin`，保存后重开终端。各语言的 Windows 安装入口见 3.1.3；没有 isolate，恶意代码防护只到进程级。

### 3.1.3 36 种语言安装方式（apt / dnf / 原生 Windows 备选）

> **必装语言只有 C、C++、Python**；其余语言只检测、不强制安装。未安装的语言会在提交页显示为不可用，设置页会标出“未检测到”，不会阻止服务启动。
>
> 下表按语言给出 Debian/Ubuntu（apt）、Fedora（dnf）与 Windows 的安装方式。**Windows 首选 WSL（3.0）**：进入 WSL 后直接使用 apt 命令，不要把 Windows 行当作首选。只有无法使用 WSL 时，才按 Windows 行安装原生工具链；原生 Windows 没有 isolate。
>
> **原生 Windows 通用依赖**：7-Zip、Git for Windows、Visual Studio Build Tools + Windows 10/11 SDK（Rust MSVC、Swift、OCaml/opam 等原生链接）、MSYS2（Objective-C、AWK、Vala、部分 binutils）。安装后在设置页点“仅重新检测”，或在终端确认命令能找到。

<details>
<summary><b>C</b>（必装）</summary>

- **apt（Debian/Ubuntu）**：`sudo apt update && sudo apt install -y build-essential gcc gdb binutils libc6-dev make`，验证 `gcc --version`。
- **dnf（Fedora）**：`sudo dnf install -y gcc gdb glibc-devel binutils make`，验证 `gcc --version`。
- **Windows**：安装 SDU MinGW（含 gcc、gdb），把 `D:\mingw64\bin` 加入系统 `Path`；验证 `gcc --version`。
</details>

<details>
<summary><b>C++</b>（必装）</summary>

- **apt（Debian/Ubuntu）**：`sudo apt install -y build-essential g++ gdb binutils libc6-dev make`，验证 `g++ --version`。
- **dnf（Fedora）**：`sudo dnf install -y gcc-c++ gdb glibc-devel libstdc++-devel binutils make`，验证 `g++ --version`。
- **Windows**：安装 SDU MinGW（含 g++、gdb），把 `D:\mingw64\bin` 加入系统 `Path`；验证 `g++ --version`。
</details>

<details>
<summary><b>Java 17 / 21 / 25 / 27</b></summary>

- **apt**
  ```bash
  sudo apt update
  sudo apt install -y ca-certificates-java openjdk-27-jdk
  javac -version && java -version
  ```
  源内没有 `openjdk-27-jdk` 时改用 `openjdk-21-jdk`，再用 3.1.2.2 的 NJU JDK 27 二进制包补齐。项目会分别实测 17/21/25/27 的 `javac --release` 能力。
- **dnf**：`sudo dnf install -y ca-certificates java-27-openjdk-devel`（源内无 27 时改用 `java-21-openjdk-devel`），验证 `javac --release 17/21/25/27`；需要 27 时使用 NJU 的 JDK 27 包。
- **Windows**：按 3.1.2.3 安装 OpenJDK 27，把 `...\bin` 加入系统 `Path`；验证 `javac -version`、`java -version`。
</details>

<details>
<summary><b>Python 3</b>（必装）</summary>

- **apt**
  ```bash
  sudo apt update
  sudo apt install -y python3 python3-pip python3-dev build-essential
  python3 --version
  ```
- **dnf**
  ```bash
  sudo dnf install -y python3 python3-pip python3-devel gcc
  python3 --version
  ```
- **Windows**：从 NJU 镜像安装 Python 3.15：<https://mirrors.nju.edu.cn/python/3.15.0/python-3.15.0-amd64.exe>，建议安装到 `D:\Program Files\Python315`，把该目录加入系统 `Path`。验证 `python --version`。
</details>

<details>
<summary><b>PyPy3</b></summary>

- **apt**：`sudo apt install -y pypy3 pypy3-dev libffi-dev`，验证 `pypy3 --version`。
- **dnf**：`sudo dnf install -y pypy3 pypy3-devel libffi-devel`，验证 `pypy3 --version`。
- **Windows**：从 <https://www.pypy.org/download.html> 下载 64 位 PyPy3，解压后把目录加入 `Path`，验证 `pypy3 --version`。
</details>

<details>
<summary><b>C# / .NET 10.0 LTS</b></summary>

- **apt / dnf**（使用 Microsoft 官方源，固定 10.0 LTS）
  ```bash
  # Debian/Ubuntu 先按 Microsoft 文档添加 packages.microsoft.com 源，然后：
  sudo apt install -y ca-certificates curl gnupg apt-transport-https dotnet-sdk-10.0
  dotnet --list-sdks
  # Fedora：
  sudo dnf install -y ca-certificates curl dotnet-sdk-10.0
  dotnet --list-sdks
  ```
- **Windows**：安装 .NET 10.0 SDK（LTS）：<https://dotnet.microsoft.com/download/dotnet/10.0>，验证 `dotnet --list-sdks` 输出 10.x。项目只把 10.x SDK 视为可用。
</details>

<details>
<summary><b>Kotlin</b></summary>

- **apt**：优先 `sudo apt install -y default-jdk unzip curl kotlin`；源内没有时用 SDKMAN：`curl -s https://get.sdkman.io | bash && sdk install kotlin`。
- **dnf**：Fedora 无官方 kotlin 包时用 snap：`sudo dnf install -y java-25-openjdk-devel unzip curl snapd && sudo snap install kotlin --classic`。
- **Windows**：用 SDKMAN（Git Bash）`sdk install kotlin`，或从 <https://kotlinlang.org/docs/command-line.html> 下载编译器。验证 `kotlinc -version`。
</details>

<details>
<summary><b>Scala</b></summary>

- **apt**：`sudo apt install -y default-jdk curl scala`（源内没有时用 coursier：<https://get-coursier.io>）。
- **dnf**：`sudo dnf install -y java-25-openjdk-devel curl scala`；没有包时用 coursier 或 SDKMAN。
- **Windows**：SDKMAN `sdk install scala`，或 coursier。验证 `scalac -version` 与 `scala -version`。
</details>

<details>
<summary><b>Go</b></summary>

- **apt**：`sudo apt install -y golang-go`，验证 `go version`。
- **dnf**：`sudo dnf install -y golang`，验证 `go version`。
- **Windows**：安装官方 MSI <https://go.dev/dl/>，默认 `C:\Program Files\Go\bin` 加入 `Path`，验证 `go version`。
</details>

<details>
<summary><b>Rust</b></summary>

- **apt**：`sudo apt install -y rustc cargo build-essential`，验证 `rustc --version`。
- **dnf**：`sudo dnf install -y rust cargo gcc`，验证 `rustc --version`。
- **Windows**：安装 rustup <https://rustup.rs>，验证 `rustc --version`。
</details>

<details>
<summary><b>Swift</b></summary>

- **apt**：Ubuntu 26.04 使用 `sudo apt install -y clang libicu-dev swiftlang`；源内没有时使用 swift.org 官方 Linux tarball。
- **dnf**：`sudo dnf install -y clang libicu-devel swift-lang`。
- **Windows**：从 <https://www.swift.org/install/windows/> 安装 Swift for Windows。验证 `swiftc --version`。
</details>

<details>
<summary><b>Objective-C</b></summary>

- **apt**：`sudo apt install -y gcc gobjc binutils libc6-dev`，验证 `gcc -x objective-c --version`。
- **dnf**：`sudo dnf install -y gcc gcc-objc binutils glibc-devel`。
- **Windows**：MinGW-w64 的 Objective-C 支持不完整，建议在 WSL 内按 apt 安装；原生 Windows 只做检测。
</details>

<details>
<summary><b>D</b></summary>

- **apt**：`sudo apt install -y ldc gcc binutils`（或 `gdc`），验证 `ldc2 --version`。
- **dnf**：`sudo dnf install -y ldc gcc binutils`。
- **Windows**：从 <https://dlang.org/download.html> 安装 DMD/LDC，验证 `dmd --version`。
</details>

<details>
<summary><b>Pascal</b></summary>

- **apt**：`sudo apt install -y fp-compiler binutils`，验证 `fpc -iV`。
- **dnf**：`sudo dnf install -y fpc binutils`。
- **Windows**：从 <https://www.freepascal.org/download.html> 安装 Free Pascal，验证 `fpc -iV`。
</details>

<details>
<summary><b>Ruby</b></summary>

- **apt**：`sudo apt install -y ruby ruby-dev build-essential`，验证 `ruby --version`。
- **dnf**：`sudo dnf install -y ruby ruby-devel gcc`。
- **Windows**：使用 RubyInstaller <https://rubyinstaller.org>，验证 `ruby --version`。
</details>

<details>
<summary><b>PHP</b></summary>

- **apt**：`sudo apt install -y php-cli`，验证 `php --version`。
- **dnf**：`sudo dnf install -y php-cli`。
- **Windows**：从 <https://windows.php.net/download/> 下载 PHP CLI，把目录加入 `Path`，验证 `php --version`。
</details>

<details>
<summary><b>JavaScript / Node.js</b></summary>

- **apt**：`sudo apt install -y nodejs npm ca-certificates`，验证 `node --version`。
- **dnf**：`sudo dnf install -y nodejs npm ca-certificates`。
- **Windows**：安装 Node.js LTS <https://nodejs.org>，验证 `node --version`。项目要求 Node 20 及以上；自动读取 Cookie 建议 Node 22.5+，推荐 26 LTS。
</details>

<details>
<summary><b>TypeScript</b></summary>

- **apt / dnf**：先安装 Node.js，再执行 `sudo npm install -g typescript`，验证 `tsc --version`。
- **Windows**：安装 Node.js 后执行 `npm install -g typescript`，验证 `tsc --version`。
</details>

<details>
<summary><b>Racket</b></summary>

- **apt**：`sudo apt install -y racket`，验证 `racket --version`。
- **dnf**：`sudo dnf install -y racket`。
- **Windows**：从 <https://racket-lang.org/download/> 安装，验证 `racket --version`。
</details>

<details>
<summary><b>Common Lisp（SBCL）</b></summary>

- **apt**：`sudo apt install -y sbcl`，验证 `sbcl --version`。
- **dnf**：`sudo dnf install -y sbcl`。
- **Windows**：从 <https://www.sbcl.org/platform-table.html> 下载 Windows 版，验证 `sbcl --version`。
</details>

<details>
<summary><b>Haskell（GHC）</b></summary>

- **apt**：`sudo apt install -y ghc build-essential`，验证 `ghc --version`。
- **dnf**：`sudo dnf install -y ghc gcc`。
- **Windows**：使用 GHCup <https://www.haskell.org/ghcup/>，验证 `ghc --version`。
</details>

<details>
<summary><b>OCaml</b></summary>

- **apt**：`sudo apt install -y ocaml`，验证 `ocamlc -version`。
- **dnf**：`sudo dnf install -y ocaml`。
- **Windows**：使用 opam <https://opam.ocaml.org>，验证 `ocamlc -version`。
</details>

<details>
<summary><b>Lua</b></summary>

- **apt**：`sudo apt install -y lua5.4 liblua5.4-dev`，验证 `lua5.4 -v`。
- **dnf**：`sudo dnf install -y lua lua-devel`。
- **Windows**：从 <https://www.lua.org/download.html> 下载或使用 LuaBinaries，验证 `lua -v`。
</details>

<details>
<summary><b>Perl</b></summary>

- **apt**：`sudo apt install -y perl`，验证 `perl -v`。
- **dnf**：`sudo dnf install -y perl`。
- **Windows**：使用 Strawberry Perl <https://strawberryperl.com>，验证 `perl -v`。
</details>

<details>
<summary><b>AWK（gawk）</b></summary>

- **apt**：`sudo apt install -y gawk`，验证 `awk --version`。
- **dnf**：`sudo dnf install -y gawk`。
- **Windows**：使用 Gawk for Windows <https://www.gnu.org/software/gawk/> 或 MSYS2 的 gawk，验证 `awk --version`。
</details>

<details>
<summary><b>Octave</b></summary>

- **apt**：`sudo apt install -y octave`，验证 `octave --version`。
- **dnf**：`sudo dnf install -y octave`。
- **Windows**：从 <https://octave.org/download> 安装，验证 `octave --version`。
</details>

<details>
<summary><b>R</b></summary>

- **apt**：`sudo apt install -y r-base r-base-dev`，验证 `Rscript --version`。
- **dnf**：`sudo dnf install -y R R-devel`。
- **Windows**：从 <https://cran.r-project.org/bin/windows/base/> 安装，验证 `Rscript --version`。
</details>

<details>
<summary><b>Ada（GNAT）</b></summary>

- **apt**：`sudo apt install -y gnat gcc binutils`，验证 `gnatmake --version`。
- **dnf**：`sudo dnf install -y gcc-gnat gcc binutils`。
- **Windows**：使用 GNAT Community / Alire <https://alire.ada.dev>，验证 `gnatmake --version`。
</details>

<details>
<summary><b>Nim</b></summary>

- **apt**：`sudo apt install -y nim`，验证 `nim --version`。
- **dnf**：Fedora 源无 nim 包时先安装 `gcc`，再使用 choosenim：`sudo dnf install -y gcc curl && curl https://nim-lang.org/choosenim/init.sh -sSf | sh`。
- **Windows**：从 <https://nim-lang.org/install.html> 安装，验证 `nim --version`。
</details>

<details>
<summary><b>Prolog（SWI-Prolog）</b></summary>

- **apt**：`sudo apt install -y swi-prolog-nox`，验证 `swipl --version`。
- **dnf**：`sudo dnf install -y swi-prolog`。
- **Windows**：从 <https://www.swi-prolog.org/download/stable> 安装，验证 `swipl --version`。
</details>

<details>
<summary><b>Mono</b></summary>

- **apt**：`sudo apt install -y mono-devel mono-runtime`，验证 `mcs --version` 与 `mono --version`。
- **dnf**：`sudo dnf install -y mono-devel mono-runtime`。
- **Windows**：从 <https://www.mono-project.com/download/stable/> 安装，验证 `mcs --version`、`mono --version`。
</details>

<details>
<summary><b>Crystal</b></summary>

- **apt**：先按 Crystal 官方仓库添加源，再执行 `sudo apt install -y build-essential git curl gcc libgc-dev libevent-dev libssl-dev libxml2-dev libyaml-dev libgmp-dev zlib1g-dev libpcre2-dev crystal`，验证 `crystal --version`。
- **dnf**：Fedora 无官方包时用 snap：`sudo dnf install -y gcc libgc-devel libevent-devel openssl-devel libxml2-devel libyaml-devel gmp-devel zlib-devel pcre2-devel snapd && sudo snap install crystal --classic`。
- **Windows**：Crystal 官方不支持原生 Windows，建议 WSL；原生只检测。
</details>

<details>
<summary><b>Vala</b></summary>

- **apt**：`sudo apt install -y valac libglib2.0-dev gcc`，验证 `valac --version`。
- **dnf**：`sudo dnf install -y vala glib2-devel gcc`。
- **Windows**：使用 MSYS2 的 mingw-w64-vala，验证 `valac --version`。
</details>

<details>
<summary><b>汇编（NASM）</b></summary>

- **apt**：`sudo apt install -y nasm binutils gcc libc6-dev`，验证 `nasm -v` 与 `ld --version`。
- **dnf**：`sudo dnf install -y nasm binutils gcc glibc-devel`。
- **Windows**：安装 NASM <https://www.nasm.us/> 与 MinGW binutils，验证 `nasm -v`。
</details>

> 一键检查（在项目目录执行）：
>
> ```bash
> for c in gcc g++ python3 javac java pypy3 dotnet kotlinc scalac go rustc swiftc gcc dmd fpc ruby php node tsc racket sbcl ghc ocamlc lua perl awk octave Rscript gnatmake nim swipl mcs crystal valac nasm; do
>   command -v "$c" >/dev/null 2>&1 && echo "OK   $c" || echo "MISS $c"
> done
> ```

### 3.2 启动服务

服务默认只监听 `127.0.0.1:28500`，局域网设备与公网默认无法访问。**Windows 推荐在 WSL 内运行**（3.0）：进入 WSL 后按 Linux 方式执行 `./start-local.sh`，Windows 浏览器访问 `http://localhost:28500` 即可，判题使用 WSL 的 isolate。原生 Windows 只是备选（双击 `start-local.bat`）。Linux / macOS 使用 `./start-local.sh`。脚本会自动切换到自身目录、检查 Node.js，并用绝对路径启动 `server.js`，便于停止脚本准确识别。

Linux / WSL / macOS / Git Bash：

```bash
cd /path/to/OJqACM
chmod +x start-local.sh stop.sh   # 首次使用
./start-local.sh
# 也可以直接：node server.js
```

启动成功后会看到：

```
  OJqACM 本地 Online Judge 已启动
  ---------------------------------
  监听地址 : 127.0.0.1:28500
  本机访问 : http://localhost:28500
  访问范围 : 默认仅本机（局域网自行部署，风险自负）
  ---------------------------------
  按 Ctrl+C 停止服务
```

浏览器打开 `http://localhost:28500` 即可使用。

唯一可选的环境变量：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `28500` | 监听端口，启动脚本与直接运行 `node server.js` 都支持 |

```bat
:: cmd：改用 3000 端口
set PORT=3000
start-local.bat
```
```powershell
# PowerShell：改用 3000 端口
$env:PORT=3000
.\start-local.bat
```
```bash
PORT=3000 ./start-local.sh        # Linux / macOS / Git Bash
```

> 监听地址在 `server.js` 中**默认固定为 `127.0.0.1`**，`HOST` 环境变量不再生效，启动日志也不再枚举网卡 IP —— 这是刻意的安全限制，避免服务（尤其是可编译运行任意代码的判题接口）被局域网或公网访问。若自行改为局域网监听，只能修改 `server.js` 顶部的 `HOST` 常量，并自行补齐访问控制、防火墙和隔离措施；风险和后果由部署者承担，禁止公网部署。

### 3.3 终止服务（一次结束全部）

| 平台 | 操作 |
| --- | --- |
| Windows（原生） | 双击 `stop.bat`；或在 PowerShell 运行 `powershell -NoProfile -ExecutionPolicy Bypass -File .\stop.ps1` |
| WSL / Linux / macOS / Git Bash | `./stop.sh` |

`stop` 脚本**一次性结束所有 OJqACM 服务**（无论用哪个端口、哪种方式启动）：

- 用不同 `PORT` 启动的多个实例一起结束；
- 通过三类线索定位进程：命令行含本项目目录的 `node server.js` 进程、`.ojq.pid` 中记录的 PID、默认端口（或 `PORT` 指定端口）上的监听进程；结束前会校验目标确实是 `node` + `server.js`，避免误杀其他程序；
- 用 `taskkill /T` 或 `SIGTERM` 连同子进程（正在判题的编译器 / 运行进程）一起终止，并清理 `.ojq.pid`；
- 没有服务在运行时也会清理残留 PID 文件，并提示“所有服务均已停止”。

也可以关掉启动窗口或按 `Ctrl+C`，但那样**只停当前这一个实例**，多实例场景请用 `stop` 脚本。

> `stop.bat` 和 Git Bash 下的 `stop.sh` 都调用同一份 `stop.ps1`（PowerShell 实现）。若提示“无法结束进程”，请以管理员身份重新运行。

### 3.4 访问范围（默认仅本机）

- 服务默认绑定 `127.0.0.1:28500`，只接受本机发起的连接；即使机器有公网 IP、开启了 VPN / 虚拟网卡，或路由器配置了端口映射，其他设备默认也连不上这个端口。
- 因此默认无需配置 Windows 防火墙放行规则，也不建议为本项目添加任何入站放行规则。若自行改为局域网监听，必须自行完成访问控制和网络隔离；禁止公网部署。
- 启动日志只显示 `http://localhost:28500`，不再枚举网卡 IP。
- 服务有用户名 + 密码登录（默认账号 `user` / `user`）；登录后右上角可切换账户、修改密码或退出。未登录访客只能只读浏览题库、题面与题单（测试点不返回）。服务**不校验 `Host` 头**，也没有 HTTPS。请勿在开着服务时访问不可信网页（恶意页面可借浏览器发起对本机端口的请求），也不要把 `data/` 目录或 Cookie 文件分享给他人。

---

## 4. 语言与编译标准

| 语言 | 标准选项 | 说明 |
| --- | --- | --- |
| C(gcc) | `gnu23` / `gnu17` / `gnu11` | 使用 gcc 实际测试可用性后展示 |
| C++(g++) | `gnu++26` / `gnu++23` / `gnu++20` / `gnu++17` / `gnu++14` / `gnu++11` | 使用 g++ 从高到低实际测试，自动使用本机最高可用标准 |
| C(clang) | `c23` / `c17` / `c11` | 使用 clang 的 ISO 标准模式，逐级降级；不允许 GNU 扩展与 `bits/stdc++.h` |
| C++(clang++) | `c++26` / `c++23` / `c++20` / `c++17` / `c++14` / `c++11` | 使用 clang++ 的 ISO 标准模式，逐级降级；不允许 GNU 扩展与 `bits/stdc++.h` |
| Python / PyPy3 | 当前解释器版本 | PyPy3 使用 `pypy3 Main.py` |
| Java | `Java 17` / `Java 21` / `Java 25` / `Java 27` | 通过 `javac --release 17/21/25/27` 编译 |
| C# | `.NET 10.0 LTS` | 只检测 10.x SDK，使用 `dotnet build` |
| Go | 本机安装版本，如 `1.26.8` | 使用 `go build` 编译，提交文件固定为 `Main.go` |
| 其余 30 门 | 本机检测到的最新版本 | 按语言使用 `gcc/g++/clang/clang++/javac/kotlinc/scalac/go/rustc/...` 或解释器执行；详见 3.1.3 |

- C++(g++) 启动时按 `gnu++26` → `gnu++23` → `gnu++20` → `gnu++17` → `gnu++14` → `gnu++11` 实际测试；C(clang) / C++(clang++) 按对应的 ISO 标准从高到低测试。最高标准不可用时，页面默认值和提交/自测都会自动降级到下一档可用标准。
- 时间限制：编译型语言（C/C++/Go/Rust/Swift/ObjC/D/Pascal/Haskell/OCaml/Ada/Nim/Crystal/Vala/汇编）为 1×；JVM/.NET/Mono 与 Racket/Common Lisp/Prolog 等为 2×；Python/PyPy3/Ruby/PHP/JavaScript/TypeScript/Lua/Perl/AWK/Octave/R 为 3×。
- 内存限制：Python/PyPy3 额外放宽 96 MB；Java/Kotlin/Scala 使用 `-Xmx`，C#/Mono 由运行时自身管理；其余语言使用进程级 rss 兜底。
- O2 优化：C / C++ 提交与自测默认带 `-O2`，可在提交按钮旁关闭；关闭后按无优化编译，便于对比调试。Go 由 `go build` 自身优化，不提供该开关。
- 代码长度：题目可设置上限（默认 600 KB），提交与自测都按 UTF-8 字节数校验，超限直接拒绝。
- 栈限制：题目可设置（0 = 不限制）；isolate 使用 `--stack`，本机进程使用 `prlimit --stack`；Java 用 `-Xss` 设置线程栈，Windows 下 C/C++ 用 `-Wl,--stack` 链接参数。
- Java 提交要求 **`public class Main`**，文件名固定为 `Main.java`，不要写包名。
- Java 标准按 17 / 21 / 25 / 27 四档提供，启动时用 `javac --release 17/21/27` 实测：只有本机 JDK 支持的目标才会标记「可用」，设置页会标出不可用项（如 JDK 21 无法编译 `--release 27`）。
- 每个测试点独立进程运行，输出大小有上限；超时、超内存、异常退出会被强制结束进程树。

---

#### 4.1 语言运行时许可证

| 语言/工具 | 许可证（SPDX） | 版权归属 |
| --- | --- | --- |
| GCC / G++ / GDB / Objective-C / Ada / Pascal / AWK / Octave | GPL-3.0-or-later（GCC 含 Runtime Library Exception） | Free Software Foundation 及各项目作者 |
| OpenJDK（Java/Kotlin/Scala 运行时） | GPL-2.0-or-later WITH Classpath-exception-2.0 | Oracle 与 OpenJDK 贡献者 |
| Python | PSF-2.0 | Python Software Foundation |
| PyPy3 | MIT | PyPy 项目贡献者 |
| .NET / C# | MIT | .NET Foundation 与 Microsoft |
| Kotlin | Apache-2.0 | JetBrains s.r.o. |
| Scala | Apache-2.0 | Scala 项目贡献者 |
| Go | BSD-3-Clause | The Go Authors |
| Rust | MIT OR Apache-2.0 | Rust 项目贡献者 |
| Swift | Apache-2.0 | Swift 项目贡献者 |
| D | BSL-1.0 | D 语言基金会 |
| Ruby | Ruby OR BSD-2-Clause | Ruby 项目贡献者 |
| PHP | PHP-3.01 | The PHP Group |
| Node.js | MIT | OpenJS Foundation |
| TypeScript | Apache-2.0 | Microsoft |
| Racket | MIT OR Apache-2.0 | Racket 项目贡献者 |
| SBCL | Public Domain OR BSD-2-Clause | SBCL 贡献者 |
| GHC / Haskell | BSD-3-Clause | GHC 贡献者 |
| OCaml | LGPL-2.1-or-later | OCaml 贡献者 |
| Lua | MIT | Lua.org / PUC-Rio |
| Perl | Artistic-1.0-Perl OR GPL-1.0-or-later | Perl 贡献者 |
| R | GPL-2.0-or-later | R Foundation |
| Nim | MIT | Nim 贡献者 |
| SWI-Prolog | BSD-2-Clause | SWI-Prolog 贡献者 |
| Mono | MIT | .NET Foundation |
| Crystal | Apache-2.0 | Crystal 贡献者 |
| Vala | LGPL-2.1-or-later | GNOME 基金会 |
| NASM | BSD-2-Clause | NASM 贡献者 |

> 以上均为**运行时外部依赖**，不随本项目源码包分发；各许可证原文与完整清单见 [`third-party.md`](third-party.md) 与 [`THIRD_PARTY_NOTICE`](THIRD_PARTY_NOTICE)。若你把编译器/运行时打进自己的发行包，必须同时履行对应许可证。


## 5. 判题规则

### 5.1 输出比对

默认宽松模式：

- 统一换行符（CRLF → LF）；
- 忽略每行末尾的空格/制表符；
- 忽略文件末尾多余空行；
- 若去除空白后 token 完全一致但排版不同，判 **PE**；
- 否则判 **WA**，展示期望输出与实际输出的首个不同行（带行号高亮）。

题目编辑页可勾选“严格比对”，此时逐字节比较（仍会统一换行符），适用于必须精确输出的题目。

### 5.2 提交号（SID）

提交号由 Node 内置 `crypto` 的 CSPRNG 生成 **14 位 Base62** 字符串，字符集为 `0-9A-Za-z`：

```
CSPRNG → 14 位 Base62（不可预测、不可顺序枚举）
7Kf3Qm9xT2pL8c
```

- 空间约为 `62^14 ≈ 8.36e24`（约 83 bit），远大于旧版 12 位十六进制的 48 bit；
- 提交详情、重判、通知与 WebSocket 都使用这个 14 位 `sid`；提交路由只接受 `[0-9A-Za-z]{14}`；
- 旧版 12 位十六进制提交号已弃用；启动时若检测到旧格式提交数据，会忽略这些记录及关联通知，并清空旧计数器；
- 提交列表按 `createdAt` 排序，不受编号格式影响。

### 5.3 资源与恶意代码防护

判题有两种执行后端，隔离强度不同；策略固定为「isolate 可用就始终使用沙箱，只有 isolate 整体不可用时才用本机进程」，设置页只显示状态和「重新检测 isolate」，不提供 auto / local 切换。

#### A. isolate 沙箱（Debian / Ubuntu 已装且可用时固定）

- **编译与运行都在沙箱内**：每次判题开两个 box（一个编译、一个运行），先 `isolate --init` 建 box，再把源码 / 输入写进 box，用 `isolate --run` 执行，最后清理 box。
- **隔离效果**：独立 mount / PID / IPC / network namespace；根目录是临时 tmpfs，只读挂载 `/usr`、`/bin`、`/lib`、`/lib64`，`/tmp` 与 `/box` 可写；因此**看不到**本机的 `data/`、代码目录与家目录，**无法联网**，以映射的普通 UID（非 root）运行。
- **限制由内核强制**：CPU 时间（`--time`）、墙钟（`--wall-time`）、内存（cgroup `memory.max`）、进程数（`pids.max`）超限即 SIGKILL，不存在「杀不掉」的子进程。
- **内存口径**：显示取该测试点进程自身的 `max-rss` 峰值；cgroup 峰值（`cg-mem`）只在 `max-rss` 缺失时兜底。编译与运行用两个独立 box，因此不会把 g++ 展开头文件时的 300 MB+ 峰值算到运行阶段。
- **计时口径**：用时取沙箱报告的 CPU 时间（`time`），与题目时限同口径；沙箱内的计时本来就从 `exec` 起算，不含判题机自身的进程创建与 MinGW 加载开销，因此本机后端那套「启动基线扣除」在 isolate 下不参与。isolate 的 `time` 精度是 1 ms，CPU 时间不足 0.5 ms 的运行会被报成 `0.000`，这类极短运行统一按 **1 ms** 记录（而不是 0），避免前端把「测得很快」当成「没有数据」。
- 依赖 `isolate-cg-keeper` 提供可写的 cgroup 树；它未运行时自动退回 rlimit 模式（内存用 `--mem` 限制、判定额外汇总 `max-rss`），隔离效果不变，只是内存限额精度略低。

#### B. 本机进程（原生 Windows、其他 Linux，或 isolate 未安装/不可用时）

- 每个测试点独立子进程运行，题目时间限制按语言倍率换算（C/C++ 1×、Python 3×、Java 2×）；到硬上限即终止进程树并判 TLE。
- 内存：C/C++/Python 通过轮询采样 RSS 监控，超过题目限制（Python 放宽 96 MB）即判 MLE；Java 用 `-Xmx` 限制堆并设置 `-Xss64m`。
- 进程树会被强制结束（Windows `taskkill /T /F`，Linux 进程组 `SIGKILL`），避免选手程序留下的子进程继续运行。
- 单测试点输出文件限制 4 MB，防止无限输出拖垮服务；判题队列并发为 1，避免多程序争抢 CPU 导致计时抖动。
- **计时口径**：从子进程创建成功（`spawn()` 返回）开始，到 `exit` 事件结束——不用 Node 的 `spawn` 事件，因为该事件由事件循环投递，实测会被推迟几十到上百毫秒，短程序只剩零点几毫秒（四舍五入成 0，前端显示成「—」）、长程序又少报。Windows 上 C/C++ 再扣除**启动基线**：用同一编译器、同一标准编译一个空 `main` 程序，按与正式判题相同的 stdio 方式空跑 5 次取最小值（本机约 10–15 ms，即 MinGW 运行时与 DLL 加载等固定开销），只保留选手程序自身的时间；基线按「语言 + 标准 + 编译器路径」缓存在进程内，每次服务启动只测一次。正式计时前仍会空跑预热一次。判定容差：已扣除基线的 C/C++ 为 `+100 ms`，其余 Windows 语言 `+250 ms`、Linux `+50 ms`，只用于覆盖进程收尾与事件循环抖动。
- **抖动抑制**：Windows 上「进程退出事件被投递到 JS 线程」有几毫秒的不确定延迟，同一份 `puts("Hello World")` 程序单次净耗时实测 p50≈5 ms、最大≈10 ms（程序本身不到 1 ms）。因此净耗时不超过 25 ms 的 C/C++ 测试点最多再跑 2 次，取其中更小的净耗时（实测 p50≈2.7 ms、最大≈5.7 ms），与 Linux isolate 的 2 ms 量级对得上；判定仍以第一次为准，重跑只用来挑更小的耗时，不改变 AC/WA/TLE 结论，重跑也不再重复预热。长程序与 Python / Java 不触发这套逻辑。
- 内存显示取轮询到的峰值 RSS，采样异步执行（Windows 用 `tasklist`、Linux 读 `/proc`）。Windows 上每次采样都要启动 `tasklist`，而 `CreateProcess` 是同步调用、会阻塞主线程约 40 ms，紧贴启动采样就会把 `exit` 事件推迟、虚增被测程序的耗时（实测 14 ms 的程序被记成 50–60 ms），所以 Windows 的首次采样推迟到 120 ms：短程序来不及采样时用预热执行的值兜底，两者都取不到才显示「—」，不影响判定。
- **平台差异（正常现象）**：Windows 本机后端用的是 MinGW 工具链，冷启动（CRT 初始化、DLL 加载、进程创建）本身带着额外开销，因此**同一份程序在 Windows 上测得的耗时通常比 Linux（isolate）高，一般高出 5 ms 到 50 ms 之间都属于正常情况**，不代表程序变慢或判题出错；跨平台横向比较耗时、或拿 Windows 上的数值去卡 Linux 的时间限制都不可靠，建议以同一平台内纵向比较为准。
- **注意**：这一后端没有文件系统与网络隔离，提交的程序可访问当前用户有权访问的文件并发起网络请求，详见第 12 节。

> 后端行为：isolate 可用时**不会回退本机进程**；编译器不在沙箱可见路径内、或沙箱创建失败时，本次提交标记为 SE 并显示原因。只有当 isolate 整体不可用（Windows、非 Debian / Ubuntu、未安装、探测失败或无权限）时，才使用本机进程，`judgedBy` 记为 `local`。

### 5.4 特殊评判（Special Judge）

**是什么**：普通判题是把选手输出与标准答案逐 token 比较，一致才算通过，只适合「答案唯一」的题。但有些题**正确答案不唯一**——要求输出任意一条合法路径、任意一种构造方案，或某个实数解；也有些题答案是实数，允许一定误差。这类题如果还逐字比对，会把正确答案判成 WA。特殊评判（Special Judge，简称 SPJ）就是让一个「裁判程序」来判断选手输出**是否合法、是否足够接近**，而不是比对文本。

**两种方式**（题目编辑页「评测方式」选「特殊评判」后选择）：

| 方式 | 适用场景 | 判定规则 |
| --- | --- | --- |
| 内置浮点误差比较 | 输出是一串整数或实数，允许误差 | 逐 token 比较：实数满足 `|实际 − 标准| ≤ eps + eps × |标准|` 即通过，其他 token 必须完全一致；项数不一致直接 WA |
| 自定义校验器 | 多解题、构造题、需要额外合法性检查 | 运行你写的校验器，由它自行判断 |

**校验器协议**（自定义校验器必须遵守）：

- 语言：C / C++ / Python，与选手代码一样在本机编译运行。
- 参数：`argv[1]` = 题目输入文件，`argv[2]` = 标准答案文件，`argv[3]` = 选手输出文件。
- 退出码：`0` 表示通过（AC）；非 0 表示不通过（WA）。
- 原因：校验器写到 stderr（或 stdout）的文字会作为判定理由显示在提交结果里，建议写清「第几项不符合什么条件」。
- 限制：10 秒、512 MB；编辑页提供 C++ / C / Python 三个模板，可点「填入模板」后修改。

示例（多解题常用写法：允许输出与标准答案相差 ±1 的整数）：

```cpp
#include <bits/stdc++.h>
using namespace std;
int main(int argc, char** argv) {
    if (argc < 4) return 2;
    ifstream ans(argv[2]), out(argv[3]);
    long long a, b;
    while (ans >> a) {
        if (!(out >> b)) { cerr << "输出项不足" << endl; return 1; }
        if (llabs(a - b) > 1) { cerr << "答案不一致：" << b << endl; return 1; }
    }
    string extra;
    if (out >> extra) { cerr << "输出有多余内容" << endl; return 1; }
    return 0;
}
```

**注意**：

- 特殊评判与「严格比对」互斥：选了特殊评判就不再走逐字比对；
- 校验器只拿到输入、标准答案、选手输出三个文件，不能依赖其他外部数据；
- 自定义校验器写错（编译失败、崩溃、超时）会把对应测试点判为 SE 并显示原因，不会静默通过；
- 多解题的标准答案仍需填一份「参考解」，校验器可以只用它做兜底或不使用。

---

## 6. 题目、题单与考试

### 6.1 添加 / 编辑题目

「题库 → 添加题目」或题目页“编辑”：

- Markdown 题干、输入格式、输出格式、提示，支持 `$...$` / `$$...$$` 数学公式与「插入图片」上传；
- 当前内置基础题单的题面数字与数学表达统一使用 LaTeX，每题至少 5 个测试点，题面样例最多 4 组；
- 多组样例（题面展示）与多组测试点（判题，可设分值）；
- “从样例导入测试点”一键复制；
- 难度指数（0–5 星，可选；0 星不显示星标）；
- 标签、知识点、来源（逗号分隔）；
- 时间 / 内存限制、代码长度上限（KB）、栈限制（KB，0 = 不限制）、严格比对开关；
- 评测方式：普通比对或特殊评判（内置浮点误差 / 自定义校验器，详见 5.4）；
- 气球颜色（可选）：ACM 赛制「气球」页使用，留空按题序自动分配。

### 6.2 题单模式

「题单 / 考试 → 新建题单 / 导入外部题单」：

- **自由练习**：仅作为题目集合，随时进入做题。
- **模拟考试**：设置开始/结束时间、题目列表、计分方式、封榜提前分钟数。
- **导入外部题单**：在题单页点「导入外部题单」，支持 PTA、牛客、洛谷与 VJudge 题单/比赛链接。示例格式：PTA `problem-sets/xxxxxxxxxxxxxxxx/exam/overview`；牛客 `acm/contest/xxxxxx`；洛谷 `training/xxxxx` 或 `contest/xxxxxx`；VJudge `contest/xxxxxx`（文档中的 `x` 均为占位，不展示实际测试编号）。系统先读取题单标题、题目数量、总分与考试时间供确认，再创建本地题单并导入全部编程题（题面、样例、限制与分值）。需要该题集访问权限时，先在「设置 → 站外 Cookie」保存对应站点 Cookie；重复导入同一题集按 `externalId` 复用已有题目。VJudge 比赛通常需要登录 Cookie，未保存时可能只返回登录页。
- **测试数据说明**：PTA 题单采用 `#0`（题目的全部测试用例）与 `#1`（AI 生成的 20 个样例）两组评判用例。PTA、牛客、洛谷的公开接口都只返回公开样例，**导入的只有测试样例，没有隐藏测试数据**；导入时会用公开样例生成测试点。PTA `#0` 的隐藏用例、牛客/洛谷隐藏数据均无法通过公开接口获取。
- **PTA 限流（HTTP 429）**：PTA 对短时间大量详情请求会限流。导入时 PTA 题目详情并发降为 2，并在请求间留出间隔；遇到 429 / 503 会按 `Retry-After` 或 1s / 2s / 4s 指数退避自动重试。自动重试仍失败时，请等待 1~2 分钟后重试，不要连续点击导入。
- **兼容性提示**：题单导入功能仅在维护者的测试机实测有效，**不代表所有设备、网络、Cookie 或站点版本均有效**；站点改版、风控、登录权限变化都可能导致失败。失败时可在题库中手动录入。
- **建议**：刷题者优先考虑从题单拉取，题面和样例更完整，能减少逐题手工录入。
- **外部题号**：洛谷、计蒜客新导入题目优先使用官方题号（如 `Pxxxx`、`Bxxxx`、`CFxxxx`、`Txxxx`），不再另编 `L0001` 之类的序号；官方题号已被占用时才追加 `-2`、`-3` 兜底。此前已经导入的旧题号保持不变。牛客、PTA 与 VJudge 仍使用内部前缀/编号。基础题与算法题仍为 `A`、`B`。

### 6.2.1 牛客基础题库（exam/oj）

- **链接构成**：`https://www.nowcoder.com/exam/oj?page=1&tab=...&topicId=<topicId>`。其中 `topicId` 是题库主题，`tab` 只是页面分类标签，`page` 为页码；清单中的主题为 `383`、`385`、`386`、`388`（算法学习篇）和 `290`、`314`、`220`、`225`、`291`（语法篇）。
- **导入原理**：先用 `topicId` 调取主题信息和题目列表，再按列表中的 `questionUUid` 读取单题页，解析标题、题面、输入/输出描述与公开样例；只使用 Cookie，不要求账号密码。Cookie 在「设置 → 站外 Cookie」保存，或使用浏览器 Cookie 自动读取。
- **题号规则**：牛客列表里的 `questionNo` 保留原文，新导入本地题号为 `N` + 原题号（例如 `noob1` → `Nnoob1`）；冲突时追加 `-2`、`-3`。
- **可见性**：导入产生的题目和题单均为个人私有（`private` + `owner`），不进入公开种子、公开题库或离线构建；仅导入者与管理员可见。
- **边界**：单题页的隐藏测试数据无法通过公开接口获取，导入只包含公开样例；Cookie 失效、风控、页面改版或未登录时可能只导入标题/占位题面，可在题库中补录。
- **测试环境实测**：牛客基础题单（`exam/oj?topicId=...`）在测试环境**未成功导入**；牛客单题样例、tracker 链接和竞赛题单在测试环境**可成功导入**。结果会受 Cookie、风控和站点版本影响。

### 6.2.2 公开题库与个人导入隔离

- **公开范围**：仓库中的公开种子与用户自行生成的离线构建只包含内置的基础 22 题（A0001–A0022）和算法 40 题（B0001–B0040），以及 S0001、S0002 两个默认题单。
- **个人数据**：外部拉取的题目、题单标记为 `private` 并记录 `owner`，属于个人相关数据；仅导入者（管理员可审计）可见，不会进入公开题库。
- **不入公开仓库**：运行数据在 `data/`（已在 `.gitignore` 中整体忽略），离线构建只内联 `lib/seed*.json` 的 62 道公开题，不读取 `data/`。不要提交 `data/`、外部题单导出包或包含导入题目的离线文件；公开仓库只保留源码、公开种子和文档。
- **导出提醒**：从题库导出题目包/题面时，如果包含个人导入题，仅应个人留存，不要提交到公开仓库或公开分发。

考试规则：

- **ACM 罚时制**：某题全部测试点通过后记 1 题；该题罚时 = 首次 AC 的分钟偏移 + 首次 AC 前非 CE 失败次数 × 20 分钟。排名按解题数降序、罚时升序。
- **按测试点计分**：每个测试点有分值，可拿部分分；每题取最好成绩求和，无罚时。排名按总分降序、解题数降序。
- **榜单状态**：AC 绿色；CE 蓝色；其他非 AC 红色。每题最早 AC 的成员标 ★ 一血。ACM 赛制在题目格显示“非AC n”（含 CE），罚时仍按非 CE 失败次数计算。
- 只有考试时间窗内的提交才会自动打上题单标记并计入成绩；窗口外提交会提示“本次提交不计入题单”。
- **封榜**：结束前 N 分钟开始隐藏新提交，结束时间到达后自动恢复展示；排行榜每 20 秒刷新一次。
- **答卷导出**：题单页“导出答卷 JSON”，包含用户、每题的提交代码、状态、分数、测试点结果、时间与内存等；在线版走 `/api/lists/:id/export`，离线版在浏览器本地生成。

### 6.3 提交代码列

首页“提交代码”列和提交记录中可直接查看最后一次提交的完整代码（按语言高亮），并可复制。

---

### 6.4 题目包导入导出

- **导出**：题库页「导出全部」把整库导成一个 zip；题目详情页「导出题目包」导出单题。两者结构一致，可互相导入。
- **包结构**：

  ```
  manifest.json             包元信息与题目清单
  <题目目录>/problem.json    题面、限制、评测方式（含特殊评判配置）
  <题目目录>/samples/1.in    展示样例（.out 为对应输出）
  <题目目录>/tests/1.in      测试点（problem.json 中标注分值与对应文件）
  ```

- **导入**：题库页「导入题目包」选择一个 zip。默认沿用包内题号，题号已存在则跳过；也可以改为「新建题号」导入（同一份包可重复导入为新题）。
- **安全与限制**：仅接受 `.zip`；包内路径不允许绝对路径与 `..`；单文件 ≤16 MB、整包 ≤64 MB；解析完成后仍走与手工建题完全一致的字段白名单校验，不会绕过限制。
- **往返范围**：标题、来源、难度、难度指数（0–5 星）、标签、知识点、题面、输入/输出格式、提示、时间与内存限制、代码长度上限、栈限制、严格比对、特殊评判（模式 / 误差 / 校验器代码）、样例、测试点（含分值）都会保留。
- **题面包（分发用）**：题库页「导出题面 zip」按当前筛选导出，题单页「导出题面包」导出该题单；与题目包不同，题面包是给人阅读/存档的 Markdown + 数据文件，不能导回系统：

  ```
  README.md                          目录索引（题号、标题、限制、样例数）
  problems/<题号>-<标题>/problem.md   完整题面（描述、输入输出、样例、提示、测试点清单）
  problems/<题号>-<标题>/samples/1.in 展示样例输入（.out 为对应输出）
  problems/<题号>-<标题>/tests/1.in   判题测试点（.out 为对应输出）
  ```

- **整套 PDF**：题库页「导出题面 PDF」按当前筛选、题单页「导出题面 PDF」按整个题单，生成 A4 打印视图（封面 + 每题一页，含样例与公式），在打印对话框中选「另存为 PDF」即得到完整 PDF；服务端不生成 PDF 文件，中文与公式沿用本机浏览器渲染。

### 6.5 重判（Rejudge）

- **单条**：提交详情页「重判」。
- **批量**：提交记录页「批量重判」，按当前筛选（用户 / 状态 / 关键词）取最近 200 条。
- 重判会清空原有判定并重新排队，**使用当前题目的测试点、分值与特殊评判配置**——适合改题后复算历史提交，或统一调整编译标准后重算。
- 提交记录会累加 `rejudgeCount`，便于识别被重判过的提交；判题队列已满（60）时拒绝。

### 6.6 站内通知

- 顶栏「通知」显示未读数；点开为通知面板，可单条点击跳转到对应页面，或「全部已读」。
- 事件来源：判题完成（AC 或失败）、批量重判开始、题目包导入结果；公告对所有用户可见。
- 通知按用户隔离，存放在本机 `data/notifications.json`；每用户最多 200 条、全局 500 条，超出按时间清理。
- 页面每 30 秒轮询一次；离线单文件版不显示通知。

### 6.7 比赛增强

- **实时榜单（WebSocket）**：题单 / 考试页会建立 WebSocket 订阅。判题完成、发布澄清、虚拟参赛变更时，服务端向订阅该题单的客户端广播「数据已变化」，前端立即重算排行榜、气球与澄清列表，无需手动刷新。榜单算法仍只在前端一份（服务端只发变更信号）；断线 3 秒自动重连，30 秒心跳保活。
- **澄清（Clarification）**：题单页「澄清」tab。考生提问；回答时可选择「公开给所有参赛者」或「仅提问者可见」，回答后会给提问者发站内通知；「发布公告」对所有用户可见。本地版没有角色权限体系，任何用户名都可以回答或发公告。
- **虚拟参赛**：题单页「虚拟参赛」按钮，输入时长（分钟）后从当前时刻重新计时。排行榜对虚拟用户按其虚拟起点平移提交时间，只统计虚拟窗口内的提交，并标注「虚拟」；虚拟成绩不受封榜隐藏影响。再次点击按钮可「取消虚拟参赛」并移除其虚拟成绩。
- **气球统计**：ACM 赛制题单页「气球」tab 展示每人每题首次 AC 的气球与总数。颜色优先取题目编辑页的「气球颜色」，未设置时按题序从调色板自动分配。

### 6.8 题面增强

- **LaTeX 公式**：题面、输入 / 输出格式、提示均支持 `$...$` 行内与 `$$...$$` 块级公式（也支持 `\(...\)`、`\[...\]`）。渲染为 MathML，由浏览器原生显示，不依赖外网 CDN；支持分数、根号、上下标、求和 / 积分、希腊字母、矩阵、`cases`、`\text{}` 等常用结构，不支持 TikZ 等排版宏包。语法异常时回退为红色错误片段，不影响其余内容。
- **图片与表格**：Markdown 既支持本地图片 `![](/uploads/xxx.png)`，也支持线上图床的 `![说明](https://example.com/a.png?w=800&h=600)`（允许 `? & = # % +` 等查询字符）；表格使用标准 `| 表头 |` 与 `| --- |` 分隔行。题目编辑页「插入图片」选择本地图片（≤8 MB），浏览器端等比压缩到 1400 px 内后上传到 `data/uploads/`。服务端校验文件头（PNG / JPEG / GIF / WebP），文件名由内容哈希生成；`/uploads/` 只提供上述扩展名并拒绝路径穿越。
- **PDF 导出**：题目页「导出 PDF」导出单题；题库页「导出题面 PDF」导出当前筛选的题目；题单页「导出题面 PDF」导出整个题单。都会打开专用 A4 打印视图（封面、题面、限制、样例、公式与图片），在浏览器打印对话框中选择「另存为 PDF」即可得到完整 PDF。中文与公式由本机浏览器渲染，不需要服务端 PDF 引擎；离线单文件版不支持该功能。

---

## 7. 编辑器与快捷键

- 语法高亮：`C` / `C++` / `Python` / `Java` / `Go` 为完整高亮，其余 29 门语言使用通用高亮回退；跟随全局“浅色 / 深色”主题（VS Code 2026 配色）。
- 代码补全：输入时弹出候选，`Ctrl+Space` 主动触发。**优先列出你在当前代码里声明的名字**，并带类型提示：
  - 基础变量与常量：`int a,b;`、`const int MAXN=1005;`、`long long sum=0;`（单字符名也支持）；
  - 数组：静态多维数组 `int mat[100][100];` 提示「数组 · int[…]」，动态数组 `vector<int> v(n);` 提示「变量 · vector<int>」；
  - 指针与堆对象：`int* p=new int[5];`、`Node* np=new Node();` 都会记录类型；
  - 结构体 / 类：`struct Node{int l,r;}; Node node;` 会记录成员，输入 `node.` / `np->` / `Class::` 时直接给出成员与方法；
  - 函数与形参：`void solve(int x,int y)` 的 `solve`、`x`、`y` 都可补全；函数体内的局部变量与 `for` 循环变量同样在内；
  - 已把名字输全时该标识符仍留在候选里，方便确认；用户声明同名时以你的声明为准，不被标准库提示盖掉。
  - C / C++ / Java 走声明解析，Python 走赋值、`for ... in`、`def`、`class`、`with ... as` 与 `self.x` 成员识别。
- **编辑器设置**：设置页可调整 Tab 长度（2/4/8，默认 4）、默认编辑模式（普通 / Vim / Emacs）、全局代码字体、字号、默认格式化风格和壁纸背景；壁纸只保存在本机浏览器，会铺满整个网页并固定显示，代码框也使用同一张壁纸。
- **代码大纲**：编辑器下方「代码大纲」可折叠，按包含关系树形列出 C/C++/Java 的 struct/class/union/enum、字段、全局变量和函数（Go 的类型/字段/函数，Python 的 `def` / `class` 与模块变量）；容器节点可展开/收起，点击条目跳到对应行，输入时自动刷新。
- **缩进**：行首按 `Tab` 跳到本行第一个非空白位置；光标在行首缩进区时按 `Tab` 对齐到下一个 4 空格制表位；在纯缩进位置按 `Backspace` 按 4 空格层级删除，不会把缩进拆成 3 个空格。
- **补全扩展**：Python 增加 `split` / `join` / `strip` / `items` 等字符串、列表、字典方法；C++ 增加 `#include <bits/stdc++.h>`、`using namespace std;`、`ios::sync_with_stdio(false);`、`cin.tie(nullptr);` 代码片段（输入 `#` 或 `u` 可触发）。
- 自动闭合 `()`、`[]`、`{}`，在括号内再次输入右括号会跳过而不是重复插入。
- 字号：编辑器工具栏的「字号」下拉可选 12–24 px，选择会记住；行号、代码与高亮同步缩放。
- 格式化：工具栏的「格式化…」下拉可选 KR / Allman 两种大括号风格；Python 进行基础缩进整理。原来的两个独立按钮已合并为一个下拉菜单。
- 行注释：`Ctrl+/` 切换当前行注释。
- 全局：`Ctrl+Enter` 提交当前题；`Ctrl+S` 保存草稿（提交页生效）。
- 草稿按 用户 + 题目 + 语言 保存，切回题目时自动恢复。

---

## 8. 账户、设置、统计与模板

- **账户（右上角用户名）**：
  - 默认账号 `user` / `user`（首个账号为管理员）；登录需要用户名与密码，密码用 scrypt 加盐哈希保存在 `data/users.json`。
  - 点击右上角用户名打开账户菜单：查看当前账号与角色、**切换账户**（输入另一个账号的用户名 / 密码，或点「本机已有账号」快速预填）、**修改密码**、**退出登录**。
  - 登录页可自助注册新账号（普通用户）；账号之间提交归属、草稿、通知、考试成绩互相独立；内置题库、默认题单与代码模板全站共享，外部导入题单/题目按 owner 私有。提交记录页默认只看当前账号，也可切换「全部用户」查看（排行榜需要）。管理员的「清空做题记录」可以选择全部用户。
  - 会话保存在服务内存中，服务重启后需要重新登录；Cookie 为 `HttpOnly` + `SameSite=Strict`，7 天有效。
  - 未登录可直接浏览题库、题面与题单；提交、编辑、导入导出、提交记录、统计与设置需要登录。访客接口不返回测试点与特殊评判代码。
- **设置**：
  - 账户信息与修改密码 / 切换 / 退出、浅色 / 深色 / 跟随系统主题；
  - 个人信息备份：导出当前账号的提交、个人题单、私有导入题目、草稿与题单进度为 JSON；导入为合并模式，冲突的提交号会重新生成，缺失题目会跳过；
  - 编译器检测结果与 8 个路径覆盖输入框（gcc / g++ / clang / clangpp / python / javac / java / go）；
  - 判题执行方式：显示当前后端（isolate 沙箱 / 本机进程）与 isolate 状态（版本、cgroup 或 rlimit 限额、不可用原因），固定策略为 isolate 可用时始终用沙箱，只有「重新检测 isolate」按钮；
  - 站外 Cookie 管理（手动粘贴或自动读取）；
  - 36 种语言的代码模板编辑与保存（每种语言独立模板；未填写的语言回退为空模板）；
  - 数据维护：清空做题记录（两步确认，见第 11 章）。
- **统计**：
  - 个人已解决题目数、总题数、AC 率、连续解题天数；
  - 近 30 天每日提交/通过柱状图；
  - 按知识点与标签统计个人 AC 率。
- 账号、模板、草稿、提交与通知保存在服务端 `data/`；主题与语言选择保存在浏览器 `localStorage`。

---

## 9. 站外拉题与 Cookie（实验性）

入口：「题库 → 拉取站外题目」。支持尝试 洛谷 / 牛客 / 计蒜客 / VJudge / 拼题A PTA 的题面与样例。

- PTA 单题需要粘贴完整题目链接（形如 `https://pintia.cn/problem-sets/<题集>/problems/<题目>`）；公开题集可免登录拉取题面、样例、时间与内存限制，私有题集或登录可见题需要在设置中保存 PTA Cookie。计蒜客支持 `https://www.jisuanke.com/problem/Txxxx` 与旧域名 `nanti.jisuanke.com/t/xxxx`；牛客支持每日一题 `nowcoder.com/practice/<hash>?channelPut=tracker2`；洛谷支持单题 `luogu.com.cn/problem/Pxxxx`，也支持 `Bxxxx`、`CFxxxx`、`ATxxxx` 等其他官方前缀，或直接输入官方题号。题单/列表页（如 `/exam/problems/type/7`）会提示打开具体题目后复制链接，不会把题集或列表编号当成题目。
- 整份题单/考试请在「题单 / 考试 → 导入外部题单」中使用 PTA `problem-sets/xxxxxxxxxxxxxxxx/exam/overview`、牛客 `acm/contest/xxxxxx`、洛谷 `training/xxxxx` 或 `contest/xxxxxx`、VJudge `contest/xxxxxx` 链接；单题拉取弹窗不负责整份题单导入。该功能只在维护者测试机实测有效，不代表所有设备均有效；只拉取公开样例，没有隐藏测试数据（PTA 的 `#0` 隐藏用例、`#1` 公开样例中的公开部分）。
- 牛客题单链接（`https://ac.nowcoder.com/acm/problem/collection/<id>`）会先识别题单并列出题目供选择，再拉取所选题目；不会再误把题单编号当作题目 ID。单题支持 `NCxxxx`、数字题号、`/practice/<hash>` tracker 链接或完整题目链接。
- 该功能依赖第三方页面结构，**经常失败**或被风控拦截；界面上已标注“实验性/可能失败”，失败时返回可读错误而非崩溃。失败属于预期行为。
- 可在「设置 → 站外 Cookie」按站点行手动粘贴 Cookie（含 **计蒜客 Jisuanke**、VJudge），或点击“自动读取”。自动读取仅在 Windows + Chrome/Edge 下尝试：
  - 读取浏览器 `Local State`，用 DPAPI 解出密钥，再 AES-GCM 解密 Cookie 数据库；
  - 受浏览器版本、加密策略、系统权限影响，可能失败；失败请手动粘贴。
- Cookie 以明文保存在 `data/cookies.json`，属于敏感信息，请勿分享该文件或整个项目目录给他人。
- 抓取内容仅建议用于个人学习；请遵守目标网站的服务条款与版权要求，不要高频请求。
- **外部题单为个人数据**：导入的题目/题单不会进入公开种子或离线发行版，但会保存在本机 `data/`；请勿把 `data/`、个人题单导出包或包含外部题目的离线文件提交到公开仓库。

---

## 10. 离线单文件版

生成：

```bash
node build-offline.js
```

输出：`dist/OJqACM-offline.html`（约 300 KB，随功能变化）。直接双击用浏览器打开。

> `README.md` 是仓库文档，不随可执行发行包分发；`dist/OJqACM-offline.html` 由用户自行运行 `node build-offline.js` 生成，本项目在任何情况下都不随发行版分发该文件。

特点：

- CSS、编辑器内核、应用逻辑、路由、62 道题（22 道基础 + 40 道算法）、两个默认题单与模板全部内联；
- 使用浏览器 `localStorage` 持久化题库、题单、草稿等本地编辑；
- 可浏览题目、编辑 Markdown、维护样例/测试点、创建题单、查看统计、生成考试答卷 JSON；
- **不能编译/运行/判题，不能自测，不能拉取站外题目，不能自动读取 Cookie**，相关按钮会提示“离线单文件版无法判题”；
- 清理浏览器站点数据会丢失离线版中的本地编辑内容。

重新生成前若修改了 `public/` 或 `lib/seed.js`，请再次执行 `node build-offline.js`。

---

## 11. 数据与备份

`data/` 首次启动自动创建：

```
data/
├─ problems.json      # 题目（含样例与测试点）
├─ submissions.json   # 提交记录（含代码、测试点结果）
├─ lists.json         # 题单 / 考试
├─ templates.json     # 各语言模板
├─ drafts.json        # 草稿
├─ cookies.json       # 站外 Cookie（敏感）
├─ counters.json      # 旧版提交号计数（已弃用，可手动删除）
├─ config.json        # 编译器路径覆盖等配置
├─ notifications.json # 站内通知（个人通知与公告）
├─ clarifications.json # 比赛澄清（提问 / 回答 / 公告）
├─ users.json         # 账号（用户名、scrypt 盐与哈希、角色；不含明文密码）
├─ uploads/           # 题面上传的图片（按内容哈希命名）
└─ runs/              # 判题临时目录
```

- 所有 JSON 写入采用“临时文件 + rename”的原子替换。
- **备份**：先运行 `stop.bat` / `./stop.sh` 结束全部服务，再复制整个 `data/` 目录即可。
- **恢复**：停止服务，用备份替换 `data/`，再启动。
- **重置**：停止服务，删除 `data/` 后启动，会重新生成 22 道基础题、默认题单 S0001、默认模板与默认账号 `user` / `user`；此操作会清空所有提交、题单、草稿、账号与 Cookie，请务必先备份。
- **账号**：`users.json` 只保存 scrypt 盐与哈希，丢失密码时可用脚本删除该文件后重启（会重建 `user` / `user`，同时删除所有账号）；会话只存在内存中，重启服务即全部失效。

- **个人信息 JSON（按账号）**：设置 →「个人信息备份」可导出/导入 `ojq-profile-*.json`。文件包含账号公开信息、做题提交（含代码与逐测试点结果）、个人题单、题单进度、私有导入题目与草稿；不包含密码哈希、会话 Cookie、站外 Cookie、AI API Key。导入时按当前登录账号合并：同名同题的题单视为已存在，提交号冲突会重新生成，目标库中不存在的题目会跳过；重复导入同一文件不会重复增加提交。

- **清空做题记录（不删题面）**：设置页 →「数据维护 → 清空做题记录…」，两步确认：
  1. 第 1 步说明影响范围并选择「全部记录 / 仅我的记录」；
  2. 第 2 步要求逐字输入「清空做题记录」四个字，确认词不一致不会执行。

  服务端会再校验一次：直接调用接口但缺少或写错确认词返回 `400`；判题队列里还有提交时返回 `409`。清空只重置 `data/submissions.json`（提交代码、逐测试点结果、AC 状态、时间与内存记录），由此派生的题库通过标记、统计进度、题单与考试成绩一并归零；**题目与测试数据、题单、模板、Cookie、草稿、站内通知都不受影响**。操作不可撤销，需要留档请先备份 `data/submissions.json`。

---

## 12. 安全说明（重要）

本系统会**编译并执行**提交的代码。隔离能力取决于平台：

| 平台 | 判题后端 | 隔离效果 |
| --- | --- | --- |
| WSL / Linux（Debian / Ubuntu，已装 isolate） | isolate 沙箱 | 无网络、只读系统目录、看不到本机文件、非 root 运行、CPU / 内存 / 进程数硬限制 |
| WSL / Linux（Debian / Ubuntu，未装 isolate） | 本机进程 | 只有超时、内存、输出大小与进程树终止限制，**无**文件系统 / 网络隔离 |
| 其他 Linux（Fedora / Arch / RHEL 等） | 本机进程（固定） | 同上；本项目不提供这些发行版的 isolate 安装路径 |
| Windows 原生（WSL 不可用时） | 本机进程（固定） | 同上，**不启用 isolate**；优先改用 WSL |

### 12.1 isolate 启用后的隔离效果

- **文件系统**：沙箱根目录是临时 tmpfs，仅挂载 `/usr`、`/bin`、`/lib`、`/lib64`（只读）、`/dev`、`/proc`、`/tmp` 与 `/box`；宿主机的 `data/`、代码目录、家目录、`/mnt` 等**都不可见**。
- **网络**：独立 network namespace，除 loopback 外无网卡，无法发起外网连接。
- **权限**：以 `/etc/subuid`、`/etc/subgid` 映射的普通 UID/GID 运行，非 root，不能 chown、挂载或提权。
- **资源**：CPU 时间、墙钟、内存（cgroup `memory.max`）、进程数（`pids.max`）均由内核强制，超限即 SIGKILL，不会留下跑飞的子进程。
- 判题仍固定单并发队列；编译与运行分别使用独立 box，互不影响计时与内存统计。

### 12.2 使用建议

- Windows 原生与未装 isolate 的 Linux 上，只运行你信任的代码；账号密码只用于区分本机使用者，**不构成对外多用户隔离**，不要把它当公开环境；WSL 内装好 isolate 后按 Linux 沙箱规则使用；
- 服务默认只监听 `127.0.0.1`；不建议改动。若自行改为局域网监听，必须自行完成访问控制、防火墙和隔离，风险自负；禁止公网部署（isolate 不改变这一点）；
- 定期备份 `data/`，Cookie 文件按密码级敏感信息对待。

### 12.3 安装 isolate（仅 Debian / Ubuntu）

本项目 Linux 沙箱只面向 **Debian / Ubuntu 系**。Fedora / Arch / RHEL 的 dnf 源没有 IOI isolate，判题固定本机进程；不要套用下面的 apt 命令。官方仓库提供 Ubuntu 22.04 `jammy-isolate`、24.04 `noble-isolate`、26.04 `resolute-isolate`，以及 Debian 12 `bookworm-isolate`、13 `trixie-isolate`。

手动安装（四步）：

```bash
# 1. 装依赖（acl 仅普通用户授权时需要）
sudo apt update
sudo apt install -y curl ca-certificates acl

# 2. 导入签名 key
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://www.ucw.cz/isolate/debian/signing-key.asc | sudo tee /etc/apt/keyrings/isolate.asc >/dev/null
sudo chmod a+r /etc/apt/keyrings/isolate.asc

# 3. 写 deb822 源；按当前系统替换 Suites
#    Ubuntu 22.04: jammy-isolate；24.04: noble-isolate；26.04: resolute-isolate
#    Debian 12: bookworm-isolate；13: trixie-isolate
echo "Types: deb
URIs: http://www.ucw.cz/isolate/debian/
Suites: resolute-isolate
Components: main
Architectures: amd64
Signed-By: /etc/apt/keyrings/isolate.asc" | sudo tee /etc/apt/sources.list.d/isolate.sources

# 4. 安装并验证
sudo apt update
sudo apt install -y isolate
isolate --version
```

**授权普通用户**（服务不以 root 运行时必须做）：Debian 包把 isolate 装成 `4754 root:isolate`。以运行 OJ 的用户执行：

```bash
OJ_USER="$(id -un)"
sudo setfacl -m "u:$OJ_USER:r-x" /usr/bin/isolate   # 立即生效
sudo usermod -aG isolate "$OJ_USER"                # 长期有效，需重新登录
```

不要把 `OJ_USER` 设为 root；root 不需要授权，项目也不建议以 root 长期运行服务。若 OJ 由其他账号运行，把 `OJ_USER` 改成那个账号。

**自动脚本**（仅 Debian / Ubuntu）：

```bash
bash tools/isolate-setup.sh --detect   # 只检测，不提权、不安装
bash tools/isolate-setup.sh            # 自动安装、授权与验签
sudo OJ_USER="$(id -un)" bash tools/isolate-setup.sh --repair  # 只修权限
```

脚本会在非 root 时通过 sudo 重新执行；解析到的用户是 root 时拒绝安装。**WSL 普通用户直接运行脚本即可；如果 WSL 登录就是 root，不需要创建用户，按 3.0.5 的四步手动安装 isolate 后直接启动即可；如果是在 root shell 中运行脚本，必须显式传 `OJ_USER=<普通用户名>`，不接受 `OJ_USER=root`。** 脚本与手动安装都会启用 `isolate.service`（旧版为 `isolate-cg-keeper.service`）；cgroup 不可用时自动回退 rlimit。

验证与排障：

- 普通用户执行 `isolate --version` 应输出 `The process isolator 2.x`；`isolate --print-cg-root` 应成功。
- `ls -l /usr/bin/isolate` 应为 `-rwsr-xr-- root isolate`；`getfacl /usr/bin/isolate` 应包含服务用户的 `r-x`。
- 仍报“权限不够”时运行 `--repair`；`/usr` 以 `nosuid` 挂载时 setuid 无效，只能改用本机进程。
- 安装或修复后重启 `./start-local.sh`，或在设置页点「重新检测 isolate」。启动横幅显示 `判题隔离 : isolate 沙箱已启用` 即生效。
- 卸载：`sudo apt purge isolate`，并删除 `/etc/apt/sources.list.d/isolate.sources` 与 `/etc/apt/keyrings/isolate.asc`。

## 13. 常见问题

<summary><strong>Q：端口 28500 被占用？</strong></summary>

<details>

<p> A：先双击 <code>stop.bat</code>（或 <code>./stop.sh</code>）结束已有服务；仍被其他程序占用时，可换端口启动，例如 <code>PORT=28501 ./start-local.sh</code>、cmd 里 <code>set PORT=28501 && start-local.bat</code>，或 <code>PORT=28501 node server.js</code>。

</details>

<summary><strong>Q：怎么一次性结束所有服务？</strong></summary>
<details>
<p> A：Windows 双击 <code>stop.bat</code>，Linux / macOS / Git Bash 运行 <code>./stop.sh</code>。它会结束所有端口上的实例并清理 `.ojq.pid`；按 `Ctrl+C` 或关闭启动窗口只会停掉当前那一个实例。
</details>

<summary><strong>Q：设置页显示未检测到编译器？</strong></summary>
<details>
<p> A：确认安装路径；在该页填写完整可执行文件路径（如 <code>D:\mingw64\bin\g++.exe</code>）并保存，或点“仅重新检测”。Java 需同时能运行 <code>javac</code> 与 <code>java</code>。
</details>

<summary><strong>Q：Java 一直 CE？</strong></summary>
<details>
<p> A：类名必须是 <code>Main</code> 且为 <code>public class Main</code>；不要使用包名；文件名由系统固定生成。若选的是 <code>Java 27</code>，而本机 JDK 版本低于 27，<code>javac --release 27</code> 会失败——在设置页看该标准是否标了「✗」，换成 17 / 21 / 25 即可。
</details>

<summary><strong>Q：初始账号是什么？忘记密码怎么办？</strong></summary>
<details>
<p> A：首次启动会自动创建 <code>user</code> / <code>user</code>（管理员），登录后请立即在右上角账户菜单修改密码。忘记密码时停止服务，删除 <code>data/users.json</code> 再启动，会重新生成默认账号（同时删除其他账号与登录状态，提交与题目不受影响）。
</details>

<summary><strong>Q：多个用户如何各自使用？</strong></summary>
<details>
<p>A：在登录页注册新账号，或点右上角用户名 →「切换账户」输入另一账号的用户名 / 密码。提交、草稿、通知与考试成绩按账号归属，提交记录页默认只看当前账号（可切「全部用户」）；题库、题单与代码模板是共享的。
</details>
<summary><strong>Q：为什么很快的程序内存显示“—”或 0？</strong></summary>
<details>
<p> A：本机进程后端通过轮询采样内存（Windows 用 <code>tasklist</code>，Linux 读 <code>/proc/<pid>/status</code>），判题前会先空跑一次做预热并同步采一次兜底；程序短到两次都没赶上时显示「—」或 0。isolate 后端直接读沙箱 meta 的 <code>max-rss</code>，即使程序极短也有值。
</details>

<summary><strong>Q：isolate 已安装但设置页仍检测不到怎么办？</strong></summary>
<details>
<p>A：先退出当前终端重新登录，执行 <code>isolate --version</code> 检查。WSL 登录就是 root 时不需要 <code>adduser</code>，按 3.0.5 的四步手动安装 isolate 后直接启动；如果当前是普通用户而只是用 <code>sudo su</code> 做安装，安装时用 <code>OJ_USER=<普通用户名> bash tools/isolate-setup.sh</code>（或手动四步后执行 <code>OJ_USER=<普通用户名> bash tools/isolate-setup.sh --repair</code>），确认后 <code>exit</code> 回普通用户，再重启服务或点「重新检测」。root 服务只建议本机实验，不要用于局域网/公网。
</details>

<summary><strong>Q：设置页显示「isolate 不可用」怎么办？</strong></summary>
<details>
<p>A：先确认系统是不是 Debian / Ubuntu 系。Fedora、Arch、RHEL 等其他 Linux 发行版没有本项目支持的 isolate 安装路径，显示不可用属正常，判题会自动使用本机进程。Debian / Ubuntu 上先运行 <code>bash tools/isolate-setup.sh --detect</code> 看系统识别与源套件是否匹配，再按 12.3 的 apt 源命令安装（或运行 <code>bash tools/isolate-setup.sh</code>，会自动 sudo 提权并完成安装与授权）；已装过则确认普通用户能执行 <code>isolate --version</code>（若报“权限不够”，按 12.3 的「授权普通用户」加 ACL 或 isolate 组）、<code>isolate --print-cg-root</code>、<code>systemctl is-active isolate.service</code>（或 <code>isolate-cg-keeper.service</code>）是否正常，再点设置页「重新检测 isolate」。原生 Windows 固定本机进程判题，显示不可用也属正常；WSL 内按 3.0.5 安装 isolate 后即可启用沙箱。未装 isolate 时判题仍可用，只是回退本机进程。
</details>

<summary><strong>Q：Debian / Ubuntu 该用哪个 isolate 源套件？</strong></summary>
<details>
<p>A：运行 <code>bash tools/isolate-setup.sh --detect</code>，它会读取 <code>/etc/os-release</code>，按“已知代号 → 仓库同名套件 → 版本号 → 就近 LTS”的顺序给出建议，并检查仓库里是否存在该套件。正式安装时脚本走同一套检测逻辑；仍不确定可用 <code>ISOLATE_SUITE=<套件></code> 覆盖（例如 <code>ISOLATE_SUITE=noble-isolate</code>）。非 Debian / Ubuntu 系统不需要选套件，判题直接使用本机进程。
</details>


<summary><strong>Q：isolate 下提示「编译器不在沙箱可见路径内」？</strong></summary>
<details>
<p>A：沙箱只挂载 <code>/usr</code>、<code>/bin</code>、<code>/lib</code>、<code>/lib64</code>，如果在设置里把 gcc / python 指到了家目录或 <code>/opt</code> 之外的路径（如 conda、自编译工具链），isolate 内看不到它。改成系统路径（如 <code>/usr/bin/g++</code>、<code>/usr/bin/python3</code>）后点「重新检测」；如果 isolate 已检测到但编译器仍不可见，本次提交会失败而不会切回本机。
</details>

<summary><strong>Q：首次判题特别慢？</strong></summary>
<details>
<p>A：Windows Defender 等安全软件会扫描新编译的可执行文件；后续测试点通常明显更快。可将 <code>data/runs</code> 或项目目录加入排除项。
</details>

<summary><strong>Q：站外拉题失败？</strong></summary>
<details>
<p>A：该功能本身就是实验性，目标站点改版或风控都会导致失败；可手动粘贴 Cookie 后重试，或直接手动录入题目。
</details>

<summary><strong>Q：其他设备能访问这个服务吗？</strong></summary>
<details>
<p>A：默认不能。服务默认只监听 <code>127.0.0.1</code>，设计上以单机使用为主，本项目不提供官方局域网 / 公网部署方案。若自行修改 <code>server.js</code> 的 <code>HOST</code> 常量用于局域网，需自行补上访问控制、防火墙和隔离措施，维护者不保证安全性或可行性；禁止公网部署（参见第 12 节与 <code>SECURITY.md</code>）。
</details>

<summary><strong>Q：时间限制为什么 Python / Java / 其他语言更宽？</strong></summary>
<details>
<p>A：判题时按语言倍率换算：Python 3×、Java 2×；这是为了抵消解释器/JVM 启动与运行开销。
</details>

---

## 14. 后续可选增强（提议，尚未实现）

以下仅为建议，**均未实现**；需要你确认后才会开发：

1. **子任务与依赖计分**：测试点分组、子任务依赖、预测试点（Pretest）。
2. **多文件提交**：C/C++ 多源文件与头文件、Java 多类/包名支持。
3. **更强隔离**：系统调用过滤（seccomp 白名单）、CPU 配额与绑核细化、多并发判题下的 box 池扩容。
4. **账号与权限增强**：更细的角色（出题人 / 管理员 / 学生）、考试防作弊日志、登录失败限速、IP 限制。
5. **学习功能**：题解/编辑、讨论区、代码历史与 diff、收藏与笔记。
6. **数据与运维**：定时备份、全量导入导出、迁移 SQLite、日志查看器。
7. **体验优化**：PWA 离线安装、国际化、移动端布局细化。
8. **公式增强**：公式换行对齐（align / gather）、化学式与单位、公式编号与交叉引用（当前是 LaTeX 子集，遇到不支持的命令会回退为错误片段）。

---

## 15. 技术说明

- 纯 Node.js 原生模块：`http`、`fs`、`path`、`child_process`、`os`，**无第三方 JavaScript 库、无 npm 依赖**；运行期调用的外部程序（isolate、gcc/g++、python3、javac/java）不随包分发，清单见第 17 章与 [`third-party.md`](third-party.md)。
- 前端为原生 JavaScript SPA（hash 路由），无框架、无构建步骤；编辑器、Markdown、彩带、路由均为自研。
- 判题：`lib/judge.js` 负责策略（编译、逐测试点、比对、9 种状态归类、特殊评判、单并发 FIFO 队列），执行后端二选一：
  - `lib/isolate.js`（仅 Linux）：`probe` 探测 `isolate --version` / `--print-cg-root` / `cg-keeper`，并用一次 `--init` + 写入 + `--cleanup` 实测 box 可写；每次判题占一对 box（编译 / 运行），`--stdin/--stdout/--stderr` 走 `/box/...`、`--meta` 走宿主路径，读 meta 的 `time`（CPU）、`max-rss`、`cg-mem`、`exitcode`、`status`（`TO`/`RE`/`SG`/`XX`）归类结果；编译产物在宿主侧从编译 box 复制到运行 box（Java 含内部类 `.class`）。
  - 本机进程：在本机编译代码（gcc / g++ / `py_compile` / `javac`），每个测试点启动独立子进程，启动即采样一次内存并按间隔轮询，配合硬超时终止进程树。原生 Windows 固定该后端；WSL 视为 Linux，优先使用 isolate。
- 特殊评判：内置浮点比较在宿主完成；自定义校验器按题目配置在本机编译运行，退出码 0 视为通过。
- 题目包：自研极简 ZIP 读写（`lib/zip.js`，基于 Node 内置 `zlib`，支持 stored/deflate），打包解包在 `lib/transfer.js`，导入结果仍走 `normalizeProblem` 白名单。
- 重判：重置提交的判定与统计后重新入队，按当前题目配置评测，累加 `rejudgeCount`。
- 通知：`lib/notify.js` 以 JSON 数组存储个人通知与公告，未读按用户计算，页面 30 秒轮询。
- 实时推送：`lib/ws.js` 实现 RFC 6455 子集（握手、掩码帧解析、文本 / ping 帧、按 listId 广播、30 秒心跳），挂在同一 HTTP 服务的 `upgrade` 事件上；只广播「数据已变化」信号，榜单仍由前端 `computeStandings` 计算，避免两套算法。
- 公式：`public/latex.js` 把 LaTeX 子集解析为 MathML，无第三方库、无 CDN，由浏览器原生渲染；`App.md` 在转义前先提取公式，避免下划线等被当作 Markdown 语法。
- 题面附件与 PDF：上传图片按内容哈希命名落到 `data/uploads/`，服务端校验文件头；PDF 由浏览器打印引擎生成，服务端不引入 PDF 库。
- 账号与会话：`lib/users.js` 用 Node 内置 `crypto.scrypt` 加盐哈希密码，会话只存内存，`HttpOnly` + `SameSite=Strict` Cookie 携带 7 天有效的 token；除登录相关接口与访客只读 GET（`/api/problems`、`/api/problems/:id`、`/api/lists`、`/api/lists/:id`、`/api/templates`）外，所有 `/api/*` 都要求有效会话，用户身份由服务端会话决定，客户端传入的 `user` 字段不再被信任。访客读取题目时服务端剥离 `tests` 与 `specialJudge`。首个账号（`user` / `user`，管理员）在空库时自动创建。
- 题面包：`lib/statements.js` 把题目渲染为 Markdown 题面并附 `samples/`、`tests/` 文件，复用 `lib/zip.js` 打包；整套 PDF 仍由前端 A4 打印视图生成（`App.printProblems`）。
- 持久化：`data/*.json` 原子写入。
- 建议浏览器：Chrome / Edge / Firefox 最新版。

---

## 16. 许可证（GPLv3）

本项目以 **GNU General Public License v3（或更高版本）** 发布。`LICENSE` 是 GPLv3 全文（29 June 2007），取自 <https://www.gnu.org/licenses/gpl-3.0.txt>，任何条款都未改写；校验值 `md5: 1ebbd3e34237af26da5dc08a4e440464`（674 行 / 35149 字节）。

许可要点：

- 可以自由使用、学习、修改、分发本项目，包括用于商业目的；
- 分发（无论源码还是二进制）必须附带完整对应源码，保留版权与许可声明，并以 GPLv3 或更高版本授权你的衍生作品；
- **GPLv3 仅在分发/convey 时触发源码义务；纯本地使用或局域网内部使用不触发该义务。**
- 本程序按 GPLv3 第 15、16 条**不提供任何担保**；
- 版权声明：`Copyright (C) 2026 OJqACM SGAP`。**分发前请把年份与名称改成你自己的**（例如 `Copyright (C) 2026 张三`）；
- 如需闭源分发等其它许可安排，须先与作者另行协商——GPLv3 不允许在衍生作品中追加额外限制。

### 桌面端分发包的许可与源码提供

- 桌面端二进制（Windows 与 Linux 的 6 种分发包）同样按 GPL-3.0-or-later 发布；每个包内随附 `LICENSE`、`THIRD_PARTY_NOTICE`、`THIRD_PARTY_NOTICE_GO.md`、`third-party.md` 与 `SOURCE.txt`（NSIS 安装界面显示 GPLv3 许可证页）。Windows 可执行文件的版本资源信息与本仓库版权声明均为 `Copyright (C) 2026 OJqACM SGAP`。
- 按 GPLv3 第 6 条，分发二进制时必须向接收者提供对应完整源码。发布二进制时请在**同一发布页**同时提供与版本一致的源码归档（例如在版本标签执行 `git archive --format=tar.gz --prefix=OJqACM-1.5.3/ -o OJqACM-1.5.3-source.tar.gz HEAD`，或上传 `desktop/` 所在提交的源码包），或提供 GPLv3 要求的书面源码提供承诺；`SOURCE.txt` 已指向源码仓库 <https://atomgit.com/sgap_guard/OJqACM>。
- 修改桌面端再分发时，必须保留上述许可与通知文件、标明修改，并以 GPLv3（或更高版本）授权衍生作品，不得追加额外限制。
- 桌面端可执行文件静态链接的 Go 模块（Wails v2 等 19 个，MIT / BSD / Apache-2.0 / Unlicense）均与 GPLv3 兼容，完整清单与许可证原文见 [`THIRD_PARTY_NOTICE_GO.md`](THIRD_PARTY_NOTICE_GO.md)。NSIS 安装包内嵌 Microsoft Edge WebView2 引导程序（`MicrosoftEdgeWebview2Setup.exe`）仅用于系统缺少运行时时的安装，该微软组件受 Microsoft 软件许可约束，不属于本项目 GPL 许可范围；在 Linux 上，GTK 3 与 WebKitGTK 4.1 运行库由系统提供。本项目不捆绑任何编译器、解释器或 isolate。
- 上述软件按 GPLv3 第 15、16 条不提供任何担保。

## 17. 第三方组件

完整清单（组件用途、版本、许可证、版权归属、来源链接、GPL 兼容性说明）见 **[`third-party.md`](third-party.md)**；各依赖许可证原文见 **[`THIRD_PARTY_NOTICE`](THIRD_PARTY_NOTICE)**。摘要：

| 组件 | 作用 | 许可证 | 是否随本项目分发 |
| --- | --- | --- | --- |
| Node.js ≥ 18（实测 22.22） | 运行服务与判题调度 | MIT | 否，系统安装 |
| isolate 2.x（实测 2.7） | Linux 判题沙箱，独立进程调用 | GPL-2.0-or-later | 否，官方 apt 源安装（仅 Debian / Ubuntu，见 12.3） |
| GCC / G++（实测 12.3） | 编译 C(gcc) / C++(g++) 提交 | GPL-3.0-or-later + GCC Runtime Exception | 否，系统安装 |
| Clang / Clang++ | 编译 C(clang) / C++(clang++) 提交（ISO 模式） | Apache-2.0 WITH LLVM-exception | 否，系统安装 |
| Python 3（实测 3.13） | 解释执行 Python 提交 | PSF-2.0 | 否，系统安装 |
| OpenJDK（实测 17） | 编译并运行 Java 提交 | GPL-2.0-or-later + Classpath Exception | 否，系统安装 |
| Go（实测 1.26.8） | 编译并运行 Go 提交 | BSD-3-Clause | 否，系统安装 |
| systemd（实测 255） | 仅 Linux：cgroup 限额（isolate cg-keeper） | LGPL-2.1-or-later | 否，系统包 |
| 系统工具（bash / coreutils / curl / tar / make / apt） | `tools/isolate-setup.sh` 在 Debian / Ubuntu 上安装沙箱时调用 | 各自许可证 | 否，系统 |
| Wails v2 v2.17.6 | 桌面端窗口、资源服务与构建框架（编译进 Windows / Linux 可执行文件） | MIT | 是，随桌面端二进制分发（许可证原文见 THIRD_PARTY_NOTICE_GO.md） |
| Go 模块（19 个：Wails 依赖、golang.org/x/crypto、x/net、x/sys、x/text 等） | 桌面端后端、窗口绑定与协议支持，静态链接进可执行文件 | MIT / BSD-2-Clause / BSD-3-Clause / Apache-2.0 / Unlicense OR MIT | 是，随桌面端二进制分发（见 THIRD_PARTY_NOTICE_GO.md） |
| Microsoft Edge WebView2 Runtime | Windows 桌面端窗口渲染（Windows 11 自带） | Microsoft 专有许可 | 否，系统提供；NSIS 安装包内嵌微软官方引导程序，仅缺失时安装 |
| AppImage runtime（AppImageKit） | Linux AppImage 自解包运行时，由 appimagetool 嵌入 | MIT | 是，嵌入 AppImage 文件 |

说明：

- 本项目自身代码为原创，**没有内置任何第三方 JavaScript 库**：无 `package.json`、无 `node_modules`、页面不引用任何 CDN；编辑器、Markdown、LaTeX→MathML、ZIP 读写、WebSocket 均自研（详见 `third-party.md` 第 2 节）。
- **第三方组件的版权各归其作者/组织所有**，本项目不对其主张任何权利，本清单也不改变它们的许可条款。
- 若你把第三方二进制一起打进自己的发行包，需自行履行其许可义务（例如 isolate 的 GPL-2.0+ 要求分发时附带对应源码或书面报价）。
- 桌面端内嵌的 Go 模块许可证原文见 [`THIRD_PARTY_NOTICE_GO.md`](THIRD_PARTY_NOTICE_GO.md)，与 GPLv3 兼容；WebView2 引导程序按 Microsoft 许可分发，不改变本项目 GPLv3 许可。
