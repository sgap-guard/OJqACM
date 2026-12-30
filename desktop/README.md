# OJqACM 桌面端（Go + Wails）

当前交付：M0 骨架 + M1 基础后端 API + M2 判题核心 + M3 其余后端 API + M4 分发包（Windows portable zip / NSIS；Linux AppImage / deb / rpm / tar.gz）。**弃用 Node 服务，后端以 Go 编译进软件本体**（Wails v2 窗口 + 内嵌 net/http 服务）。M3 的 external / ai、题目与题单写操作 / 导入导出、个人资料导入导出、题目澄清已迁移完成；未知 /api 路径仍走 501 兜底（Node 版为 404）。桌面端默认固定监听 `127.0.0.1:28500`，不静默回退随机端口；Windows 任务栏图标右键提供「打开主界面」与「退出服务」，关闭窗口会提示驻留任务栏或退出并关闭服务。

## 结构

```
desktop/
├── go.mod                     # module ojqacm/desktop
├── main.go                    # Wails 启动：内嵌服务 → 就绪探测 → 窗口
├── app.go                     # 生命周期回调（启动/退出清理）
├── assets.go                  # //go:embed all:web/public
├── wails.json                 # Wails CLI 配置
├── internal/
│   ├── server/                # 内嵌 HTTP 服务：静态资源 + /api/ping + 挂载 API
│   ├── api/                   # API 与单测（api.go/data.go/notify.go/uploads.go/judge_api.go；M3：problems_write.go/profile.go/ai_m3.go/m3_common.go）
│   ├── pack/                  # 题目包/题面包 zip 读写（移植 lib/zip.js、lib/transfer.js、lib/statements.js）
│   ├── extsvc/                # 站外拉题/题单/HTML→Markdown/浏览器 Cookie 自动读取（移植 lib/external.js）
│   ├── judge/                 # 判题核心（移植 lib/judge.js、lib/spj.js、lib/isolate.js）
│   │   ├── judge.go           # 队列、后端选择、提交/自测组织、重判、通知与 WS 广播
│   │   ├── compile.go         # 34 门语言编译命令与错误文案（compileSubmission）
│   │   ├── exec.go            # 本机进程执行、计时/内存采样、栈限制、超时杀进程树
│   │   ├── exec_windows.go    # Windows Job Object + tasklist 内存采样
│   │   ├── exec_unix.go       # Unix 进程组 + /proc 内存采样 + prlimit 栈限制
│   │   ├── compare.go         # 输出比对（strict/loose）、diff、分数分配、编码回退
│   │   ├── spj.go             # 特殊评判：float 误差比对、code 校验器
│   │   ├── isolate.go         # Linux 原生 isolate 探测与 box 会话
│   │   ├── wsl.go             # Windows WSL2 发行版探测与 isolate box 会话
│   │   └── sandbox.go         # isolate 编译/运行、特殊评判接线、编译器可见性校验
│   ├── ws/                    # WebSocket Hub（RFC6455 手写实现，subscribe/broadcast/心跳）
│   ├── store/                 # data/*.json 兼容存储、种子合并、原子写 + 单测
│   ├── users/                 # scrypt 账号、内存会话、ojq_sid Cookie（与 Node 版互通）
│   ├── envdetect/             # 编译器与语言标准探测（移植 lib/env.js）
│   └── langs/                 # 34 门语言元数据（移植 lib/languages.js）
├── scripts/sync-public.go     # 构建前同步 ../../public 与 lib/seed-*.json
├── frontend/wailsjs/          # Wails 生成的 JS 运行时绑定（.gitignore 忽略）
├── web/public/                # 生成目录（.gitignore 忽略）
├── packaging/                 # 分发包资源（Linux desktop/copyright/spec/README，Windows README）
├── scripts/package-windows.ps1 # 构建 Windows portable zip + NSIS 安装包
├── scripts/package-linux.sh   # 构建 Linux tar.gz / deb / rpm / AppImage
└── build/                     # Wails 构建资源（appicon、windows/installer/project.nsi）与产物（bin/、dist/ 忽略）
```

前端 `public/` 源文件不改动；`scripts/sync-public.go` 在构建前把它复制到 `desktop/web/public/`，再由 `go:embed` 编译进可执行文件。

## M0 行为

1. 启动内嵌 HTTP 服务，绑定 `127.0.0.1`：优先 `OJQ_PORT` 环境变量，其次 `28500`，被占用则自动改用系统分配的空闲端口。
2. 轮询 `GET /api/ping` 直到返回 200（超时 5 秒）才进入窗口阶段。
3. Wails 窗口加载内部资源协议，AssetServer Handler 一律 302 到 `http://127.0.0.1:<port>/`；
   WebView2 对非 `wails.localhost` 请求直接放行，前端最终运行在标准同源 origin 下（`fetch` / Cookie / WebSocket 语义与浏览器版一致）。
4. 退出：`OnShutdown` 调 `Handle.Shutdown()`（`http.Server.Shutdown` 3 秒超时 + 等待 serve goroutine），`defer` 兜底，幂等。
5. 静态资源通过 `http.ServeContent` 提供（支持 Range / HEAD）。
6. 单实例锁：`SingleInstanceLock{UniqueId: "com.sgap.ojqacm"}`。

## M1 范围（基础后端 API）

已实现（接口路径、JSON 结构、Cookie 语义与 Node server.js 对齐）：

- 认证：`GET /api/auth/me`、`POST /api/auth/login`、`POST /api/auth/register`、`POST /api/auth/logout`、`POST /api/auth/password`
- 账号：`GET /api/users`、`POST /api/users/ai`
- 环境与配置：`GET /api/env`、`PUT /api/config`
- 模板与草稿：`GET/PUT /api/templates`、`GET/PUT /api/drafts`
- 上传：`POST /api/uploads`、`GET /uploads/{name}`
- 题库/题单/提交/通知只读与基础写：`GET /api/problems`、`GET /api/problems/{id}`、`GET /api/lists`、`GET /api/lists/{id}`、`GET /api/submissions`、`GET /api/submissions/{sid}`、`GET /api/notifications`、`POST /api/notifications/read`、`POST /api/notifications/announce`
- 数据兼容：`data/*.json` 与 Node 版同格式读写，支持读取已有数据（`OJQ_DATA_DIR` 指向旧 `data/` 即可）；首次空库自动写入内置 62 题（基础 22 + 算法 40）与 2 个题单，默认账号 `user` / `user`。

M1 阶段曾未迁移的接口（题目与题单写操作/导入导出、个人资料导入导出、AI、Cookie 与站外拉题、题目澄清）已在 M3 全部迁移；已无遗留的 501 业务接口（仅未知 `/api/*` 路径仍返回 501 兜底）。

数据目录：默认 `%APPDATA%\OJqACM\data`，可用 `OJQ_DATA_DIR` 覆盖；首次启动不会改动仓库内 `data/`。

环境探测（`internal/envdetect`）：启动时后台预热 `/api/env`；Windows 下用纯 Go PATH 查找替代 `where` 子进程，工具缓存预解析不阻塞关键路径，核心编译器版本/语言标准与其他语言探测全部并行（首次约 1.5–2 秒，之后走内存缓存）。

启动预热与跳转优化：
- 启动后台按顺序预热「编译器探测 → 沙箱探测（WSL isolate / 本机 isolate）」，两者不再并发争抢 CPU/WSL 资源；设置页首次打开、首次提交无需再等 `/api/sandbox` 冷探测。
- WSL isolate 探测把系统信息、工具路径、box 初始化/可写性校验/清理合并为单次 `wsl.exe` 脚本调用（冷探测由约 3.8 秒降到约 1.2 秒）。
- `GET /api/problems` 按 `store` 版本号与观察者缓存序列化结果，状态任意变更后自动失效（登录后首屏与游客首屏不再重复序列化约 1.4 MB JSON）。
- `store.Store` 新增 `Version()`（每次 `Update` 递增），用于响应缓存失效判断。

## M2 范围（判题核心）

已实现（接口、字段与判定口径对齐 Node server.js / lib/judge.js / lib/spj.js）：

- 接口：`POST /api/submit`（201 `{sid}`）、`POST /api/run`（自测，不落库）、`POST /api/submissions/clear`（确认词「清空做题记录」，忙碌时 409）、`POST /api/submissions/{sid}/rejudge`、`POST /api/rejudge`（批量重判，最多 200 条，可选 problemId/status/sids/limit）、`GET /api/sandbox(?refresh=1)`；`PUT /api/config` 后立即同步判题使用的编译器环境。
- WebSocket：服务启动后任意路径升级（`http.Hijacker` 手写 RFC 6455，帧上限 1 MB，30 秒 ping/pong），支持 `subscribe`/`unsubscribe`/`ping`；判题完成广播 `{type:'update', reason:'judge', sid, at}`（按 listId 路由），清空广播 `{type:'clear', reason:'clear', removed}`。
- 判题队列：串行 worker，上限 60 条（`submit`/`run`/`rejudge` 超出返回 429）；提交记录状态码 `ac/wa/pe/tle/mle/ole/re/ce/se`，14 位 Base62 SID 与 Node 版一致。
- 判定：strict/loose 输出比对、PE diff（前后文 2 行）、默认 100 分分配（`tests[].points` 优先）、特殊评判 float（误差钳制 1e-6/1e-12~1）与 code（C/C++/Python 校验器，参数 `inFile ansFile outFile`）、代码长度限制（`codeLimitKB`）。
- 执行器：
  - **Windows 本机**（默认）：Job Object 进程树 + `psapi!GetProcessMemoryInfo` 直接采样内存（替代每次启动 `tasklist`，部分机器单次 `tasklist` 超过 1 秒）+ 启动开销基线扣除（C/C++ 极短耗时重测）；计时口径与 Node 对齐：起点取子进程创建后并扣除 Go 侧句柄/Job 准备固定开销；
  - **Linux 本机**：进程组 + `/proc` 采样 + `prlimit` 栈限制；
  - **Linux isolate**：Debian 系自动探测 isolate + cgroup keeper，`--cg` 隔离编译/运行；
  - **Windows WSL2 isolate**（可选，需 `OJQ_SANDBOX=wsl` 或 `isolate`）：探测 WSL2 Debian/Ubuntu 发行版中的 isolate，通过 `wsl.exe -d <distro> --exec` 在 WSL 文件系统内编译与运行，编译器和运行结果受 isolate 限制；WSL 不可用时自动回退到 Windows 本机（`fallback` 记录原因）。每次操作都需要启动 `wsl.exe`，单次提交明显慢于本机执行器，因此不再作为 Windows 默认。
- 后端选择：`OJQ_SANDBOX=local` 强制本机；Linux 原生 isolate 可用→`isolate`；Windows 默认 `local`，仅显式 `OJQ_SANDBOX=wsl`（或 `isolate`）且 WSL isolate 可用时→`isolate`（`runner=wsl`）。`/api/sandbox` 返回 `{mode, backend, platform, isolate, fallback, runner, wsl}`。
- 回归：同一批 T0001–T0006 提交（C++ AC/WA/PE/CE/RE/TLE/MLE、Python AC、Java AC、SPJ float AC/WA、SPJ code AC/WA）与 6 个 `/api/run` 场景在 Go 桌面端（本机后端）与 Node 版逐字段一致（见 `.work/logs/m2-reg-result.log`、`m2-reg-pw.log`）；WSL isolate 后端另有单测 `TestWSLBackendJudgeIntegration` 覆盖 C++/Python/Java/Go/TLE 与自测。

## M3 范围（其余后端 API）

已实现（接口路径、JSON 结构、状态码与 Node server.js 对齐；Go 单测与 Node 对照验证）：

- 题目写操作与导入导出：`POST /api/problems`、`PUT/DELETE /api/problems/{id}`、`GET /api/problems/{id}/export`、`POST /api/problems/export`、`POST /api/problems/statements`、`POST /api/problems/import`（题目包 zip 导入导出与题面包 zip 导出；`internal/pack` 移植 `lib/zip.js`、`lib/transfer.js`、`lib/statements.js`）。
- 题单写操作与比赛增强：`POST /api/lists`、`PUT/DELETE /api/lists/{id}`、`GET /api/lists/{id}/export`（考试数据 JSON）、`GET/POST /api/lists/{id}/clarifications`、`POST /api/clarifications/answer`、`POST /api/lists/{id}/announce`、`POST/DELETE /api/lists/{id}/virtual`。
- 个人资料：`GET /api/profile/export`、`POST /api/profile/import`（不导入密码与 AI Key；私有题/题单按题目 ID 映射恢复）。
- AI 编题：`GET/PUT /api/ai/config`、`POST /api/ai/test`、`POST /api/ai/generate`、`POST /api/ai/tests`；API Key 使用与 Node 版兼容的 AES-256-GCM + scrypt（主密钥来自 `OJ_AI_MASTER_KEY` 或 `data/ai-master.key`），参考程序与 20 个测试点通过 `judge.RunOnce` 验证。
- Cookie 与站外拉题：`GET/PUT /api/cookies`、`POST /api/cookies/auto`、`POST /api/external/fetch`、`POST /api/external/list/preview`、`POST /api/external/list/import`；`internal/extsvc` 移植 PTA/牛客/洛谷/VJudge/计蒜客抓取、HTML→Markdown 与题单解析；启动时清理旧 PTA 题面。
- 回归：Go 单测覆盖题目/题单/澄清/资料/Cookie/AI 配置与 mock 对话；Node 对照测试逐项比对题目、题单、澄清、通知、Cookie、AI 配置、个人资料与题目包互认（见 `.dumate/task-context-3koeB2-8.md`）。
- 已知限制：未知 `/api/*` 路径桌面端返回 501 兜底（Node 为 404）；站外拉题依赖外部站点页面结构/Cookie，本次仅做解析实现与离线/对照验证，未逐站联网实测；Windows 浏览器 Cookie 自动读取采用纯 Go 只读解析 SQLite + DPAPI，本次未在真实浏览器环境实测；托盘菜单为 Windows 实现，Linux 无系统托盘，关闭窗口即退出并停止服务。

## M4 范围（分发包）

- **Windows**（`scripts/package-windows.ps1`）：调用 Wails 构建 `OJqACM.exe`，并执行 `wails build -nsis -installscope user -webview2 download` 生成 NSIS 安装包。`build/windows/installer/project.nsi` 覆盖 Wails 默认模板：中文安装界面、GPL 许可证页（`license.txt`）、随包安装 `licenses/`（LICENSE、THIRD_PARTY_NOTICE、THIRD_PARTY_NOTICE_GO.md、third-party.md、SOURCE.txt、README.txt）、当前用户安装到 `%LOCALAPPDATA%\Programs\OJqACM`、桌面与开始菜单快捷方式；卸载保留 `%APPDATA%\OJqACM` 用户数据。另生成 portable zip（`OJqACM.exe` + 许可与说明文件）。
- **Linux**（`scripts/package-linux.sh`）：在 Linux / WSL 用 `go build -trimpath -buildvcs=false -tags "desktop,production,webkit2_41" -ldflags "-w -s" -o build/bin/ojqacm .` 构建，生成 tar.gz、deb（`Depends: libgtk-3-0 | libgtk-3-0t64, libwebkit2gtk-4.1-0`，文档在 `/usr/share/doc/ojqacm/`）、rpm（`Requires: gtk3, webkit2gtk4.1`）与 AppImage（依赖系统 GTK3 / WebKitGTK 4.1）。appimagetool 首次从 `https://github.com/AppImage/AppImageKit/releases/download/continuous/appimagetool-x86_64.AppImage` 下载到 `.work/tools/`（可用 `APPIMAGETOOL` 覆盖）。deb / rpm 在 `/tmp` 临时目录构建，避免 WSL `/mnt/*` 权限位问题。
- **产物**：`desktop/build/dist/`（已 gitignore），包含 6 个分发包与 `SHA256SUMS-windows.txt` / `SHA256SUMS-linux.txt`；版本取自 `wails.json` 的 `productVersion`（1.5.0）。
- **许可合规**：各包携带 GPLv3 全文、第三方通知（含 `THIRD_PARTY_NOTICE_GO.md` 的 19 个 Go 模块许可证原文）与 `SOURCE.txt`；按 GPLv3 第 6 条，二进制发布须在同一发布页提供对应源码归档。构建工具与编译器 / 解释器 / isolate 均不随包分发；NSIS 内嵌的 Microsoft WebView2 引导程序受 Microsoft 许可约束（见根 README 第 16、17 章与 `third-party.md`）。
- **macOS**：暂不提供二进制分发（按用户要求本轮不处理）。

## 构建与运行

前置：Go 1.26+（本机 1.27.5）、WebView2 Runtime（Win11 自带）、Wails CLI v2。

```bash
cd desktop

# 国内网络建议用 Go 代理（也可用 goproxy.io）
export GOPROXY=https://goproxy.cn,direct

# 构建前同步生成数据（web/public 与 internal/store/seed；public/ 或 lib/seed-*.json 改动后需重新执行）
go run scripts/sync-public.go

# 单测（server 包不依赖 web/public，可单独先跑）
go test ./internal/server/
go test ./...
# 本机判题集成测试：Windows 默认即本机执行器（可设 OJQ_SANDBOX=local 显式指定）；WSL 执行器测试需 OJQ_SANDBOX=wsl
# OJQ_SANDBOX=local go test ./internal/judge/
# 测试机 PATH 中需把 MinGW 目录置于 Git 自带 mingw64 之前，否则 C++ 子进程可能因 libstdc++ DLL 冲突崩溃

# 依赖整理/编译
go mod tidy
go build ./...

# 安装 Wails CLI（一次）
go install github.com/wailsapp/wails/v2/cmd/wails@v2.17.6

# 开发运行 / 生产构建（输出到 build/bin）
wails dev
wails build
```

调试用环境变量：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `OJQ_PORT` | `28500` | 优先监听端口，占用则退回系统分配 |
| `OJQ_DATA_DIR` | `%APPDATA%\OJqACM\data` | 桌面端数据目录（指向旧 `data/` 可复用 Node 版数据） |
| `OJQ_ACCESS_LOG` | 空 | 指定文件路径后把每次 HTTP 请求写入该文件 |
| `OJQ_WEBVIEW_DATA` | `%APPDATA%\OJqACM\webview` | WebView2 用户数据目录，可覆盖（受限环境/便携场景用） |
| `OJQ_SANDBOX` | 空（自动） | 默认 Linux 优先原生 isolate、Windows 用本机执行器；`local` 强制本机；`wsl` 或 `isolate` 在 Windows 上显式启用 WSL2 isolate |
| `OJQ_WSL_DISTRO` | 空（默认发行版） | 指定用于判题的 WSL2 发行版 |

## 后续批次

- ~~M1：store / users / auth / config / env / templates / drafts / uploads 等基础 API~~（已完成）。
- ~~M2：judge 队列、spj、isolate / WSL / Windows 本机执行器、WebSocket 广播~~（已完成）。
- ~~M4：Windows portable zip + NSIS 安装包；Linux AppImage / deb / rpm / tar.gz；根 README 与许可通知~~（已完成，macOS 二进制暂不提供）。
- ~~M3（剩余）：external / ai、题目与题单写操作/导入导出、个人资料导入导出、题目澄清、`data/` 迁移与回归验证~~（已完成；未知 `/api/*` 路径 501 兜底、站外拉题未逐站联网与浏览器 Cookie 自动读取未做实机验证为剩余差异）。
