# 贡献指南

最后更新：2026-12-29

感谢你愿意参与 OJqACM。请在写代码前先读完本指南；本项目是本地优先的开源项目，维护者时间有限，协作方式和普通商业项目不同。

## 先读这些

- 仓库：<https://atomgit.com/sgap_guard/OJqACM>
- 项目说明与限制：[README.md](README.md)
- 安全问题：[SECURITY.md](SECURITY.md)
- 行为准则：[CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- 第三方组件与字体许可：[third-party.md](third-party.md)

## 项目性质与维护节奏

这是一个 **vibe coding / AI 辅助开发** 项目。维护者是在学余时间调教 AI、运行本地测试、复现问题和修补产物的学生，平时也无法保证足够的调教时间；不是全职维护者，也没有团队或 SLA。

因此请预期：

- 维护者不能保证及时审查、复现、回复、调试或合并你的 Issue/PR。
- 你的贡献**可能最多一个月甚至更久都没有消息**；没有回复不代表拒绝，但也不构成合并承诺。
- 请不要重复开 Issue、反复 @ 维护者或提交内容相同的 PR。可以在 30 天后礼貌补充一次进展。
- 如果问题紧急或你必须马上使用某项功能，请 fork 并在自己的副本中维护；不要依赖本项目的时间线。
- 安全问题仍请走私密渠道；但同样不保证即时响应。

维护者会根据项目范围、风险、可验证性和剩余精力决定是否处理，不会因为 PR 很大、AI 生成得很快或催促得很频繁而跳过审查。

## 协作平台

本项目**只接受 AtomGit 平台上的 Issue 和 Pull Request**：

- 仓库：<https://atomgit.com/sgap_guard/OJqACM>
- Gitee、GitHub、邮件列表、聊天群或其他平台提交的 Issue/PR 不纳入处理范围，可能被忽略。
- 安全问题不要开公开 Issue，请先阅读 [SECURITY.md](SECURITY.md)。

## 参与贡献的边界

### 法律与平台规则

你提交的代码、题面、测试数据、文档、图片、字体和提示词必须：

- 不违反你所在地区及适用平台的法律法规；
- 不侵犯著作权、商标权、隐私权或其他第三方权利；
- 不包含未经授权的专有代码、破解工具、绕过授权或规避访问控制的实现；
- 不包含恶意代码、后门、凭据窃取、键盘记录、未经授权的远程控制、破坏性脚本或隐藏网络外联；
- 不接受“先提交危险实现，之后再删”的贡献；
- 不使用本项目帮助攻击、扫描、骚扰或未授权访问任何系统。

不确定是否合规时，先在 Issue 中说明，不要直接提交。

### 不得违反项目初衷

OJqACM 的初衷是：**本地优先、自己部署、自己掌握数据的学习型 Online Judge**，不是公网 SaaS，也不是匿名攻击平台。

贡献不得：

- 移除或弱化“仅本机 / 自行负责的局域网”边界；
- 默认开放公网监听、绕过鉴权、关闭判题隔离或伪造安全状态；
- 把用户数据、提交源码、Cookie 或密钥发送到未声明的第三方；
- 增加隐蔽遥测、广告、追踪、挖矿、代理池或其他与 OJ 无关的功能；
- 用“实验性功能”掩盖已知的破坏性行为。

项目不承诺公网安全；如果你要改变部署边界，必须在 PR 中单独说明风险、默认值和回滚方式。

### 不得注入危险代码

以下内容一律不接受：

- 反弹 shell、下载执行远程脚本、无授权的文件读写或命令执行链；
- 窃取或回传 data/、账号、Cookie、API Key、提交源码、日志或环境变量；
- 以判题、题面、模板、字体、图片或依赖为载体的隐藏载荷；
- 未经说明修改监听地址、Host 校验、CSRF、鉴权、文件权限或隔离策略；
- 用混淆、编码或生成器隐藏上述行为。

安全相关改动必须说明：威胁模型、默认配置、失败模式、测试方法和兼容性影响。

## 开发环境

### 基础要求

- Node.js **20 及以上**；README 的开发测试版本为 v26.13.1。
- 项目没有 npm 依赖，**不需要 npm install**。
- Windows 推荐使用 WSL；原生 Windows 使用 start-local.bat。
- 判题相关改动需要本机编译器；isolate 仅支持 Debian/Ubuntu 系，其他环境会回退到本机进程。
- 不要提交 data/、dist/、Cookie、密钥、日志、用户提交源码或个人路径。

### 启动

Linux / macOS / WSL / Git Bash：

~~~bash
chmod +x start-local.sh stop.sh
./start-local.sh
# 或
node server.js
~~~

原生 Windows：

~~~bat
start-local.bat
~~~

默认访问 <http://localhost:28500>。停止服务使用 ./stop.sh 或 stop.bat；需要换端口时使用 PORT=3000 ./start-local.sh（Windows 对应 set PORT=3000 后启动）。

### 目录速览

- server.js：HTTP 服务、路由、鉴权与接口入口。
- lib/：判题、isolate、环境探测、语言、种子数据、存储、导入导出、用户、通知、AI 等后端逻辑。
- public/：前端入口、样式、编辑器、LaTeX、页面视图与交互。
- data/：本机运行时数据，**不提交**。
- dist/：离线单文件构建产物，**不提交**。
- tools/isolate-setup.sh：Debian/Ubuntu isolate 安装辅助脚本。

## 推荐编辑器

WebStorm 和 VS Code 都可以。选择你熟悉的即可；不要为了编辑器提交无关的格式化改动。

### WebStorm（推荐给完整项目开发）

1. 安装 Node.js 20+，在终端确认 node -v、npm -v。
2. 用 WebStorm 打开仓库根目录，不要只打开 public/ 或 lib/。
3. 打开 **Settings / Preferences → Languages & Frameworks → Node.js**，把 Node interpreter 指向本机 Node。
4. 在 **Run → Edit Configurations** 新建 Node.js 配置：
   - JavaScript file：server.js
   - Working directory：仓库根目录
   - Environment variables：需要时设置 PORT=28500
5. 运行配置，浏览器打开 http://localhost:28500。
6. 可选插件：Markdown（编辑文档）、GitToolBox（Git 状态提示）。不要依赖未配置的 ESLint/Prettier 自动改写全文件。
7. 修改后使用 WebStorm 的 Node 终端运行语法检查与手工验证。

### VS Code（轻量方案）

1. 安装 Node.js 20+，在集成终端确认 node -v。
2. 用 VS Code 打开仓库根目录。
3. 推荐扩展：
   - **JavaScript and TypeScript Nightly**（或使用内置 JS 支持）
   - **ESLint**（仅作为提示；仓库未承诺 ESLint 配置）
   - **GitLens**（查看变更历史）
   - **Markdown All in One**（文档编辑）
   - **Error Lens**（可选，快速定位语法错误）
4. 在集成终端执行 ./start-local.sh 或 node server.js；Windows 用 start-local.bat。
5. 需要调试时新建 Node.js launch 配置，入口为 server.js，cwd 为仓库根目录。
6. 不要使用 Live Server 之类静态服务器代替 server.js；本项目需要 API、鉴权和判题服务。

## 提交前检查

至少执行语法检查：

~~~bash
for f in server.js build-offline.js lib/*.js public/*.js; do
  node --check "$f" || exit 1
done
bash -n start-local.sh
bash -n stop.sh
bash -n tools/isolate-setup.sh
~~~

需要验证离线构建时：

~~~bash
node build-offline.js
~~~

离线产物只用于本地验证；是否提交 dist/ 以维护者的发布流程为准，默认不要把本地构建产物混入功能 PR。

涉及界面的改动，请本地启动并手工检查：

- 登录、退出、账号切换；
- 题库、题目详情、上一题/下一题；
- 题面 LaTeX、样例、测试点；
- 主题：跟随系统 / 深色 / 浅色；
- 壁纸、界面材质、文字颜色和透明度；
- 难度指数 0–5 星；
- 提交或自测在改动范围内正常；
- 改动没有把用户数据或密钥写入页面、日志或仓库。

## Vibe coding 贡献规则

**允许使用 AI / vibe coding 协助开发，但必须披露。**

任何由 AI 实质性生成的代码、测试、文档或题面，PR 都必须附带**逐轮对话的提示词记录**，不能只给最终提示词、总结或“我用 AI 写的”一句话。

必须在 PR 中新增（或在 PR 描述中完整提供同等内容）：

~~~text
ai-prompts/<pr-slug>.md
~~~

文件按时间顺序记录每一轮：

~~~markdown
# AI prompts

- 日期：2026-12-29
- 模型/工具：<模型名与版本>
- 关联 Issue/PR：<链接>

## Turn 1
Prompt:
<用户输入的完整提示词；可删除密钥和个人信息>

Result / summary:
<这一轮产出了什么，是否采纳>

Files:
<涉及文件>

## Turn 2
Prompt:
...
~~~

要求：

- 逐轮保存**实际提示词**，不要只保留最后一轮；
- 如提示词含 Cookie、API Key、个人路径、用户数据，必须脱敏；
- 说明哪些内容由 AI 生成、哪些由人修改和验证；
- 提交者仍需对最终代码负责，不能把“AI 生成的”作为免责理由；
- 未附提示词记录的实质性 AI 贡献，维护者可以要求补充后再审查，或直接关闭 PR；
- 不接受把提示词记录写成与真实对话不一致的“事后编造记录”。

## Issue 与 PR

请使用仓库模板。推荐标签：

- bug
- enhancement
- documentation
- security
- good first issue
- help wanted

security 标签只用于不包含漏洞细节的公开讨论；真实漏洞请走私密渠道。

PR 应保持范围单一，并说明：

- 改了什么、为什么改；
- 如何测试，实际结果是什么；
- 是否改变安全边界或部署方式；
- 是否包含 UI 截图；
- 是否提交了数据、密钥或用户内容（应为“没有”）；
- 是否使用 AI，以及 ai-prompts/ 文件位置；
- 是否接受 GPL-3.0-or-later 许可。

不要在一个 PR 中混合无关重构、格式化、功能和安全改动。维护者可能没有时间拆分你的大 PR，过大或无法验证的 PR 会被搁置。

## 许可证与第三方内容

贡献的代码默认按本仓库的 **GPL-3.0-or-later** 许可发布。提交 PR 即表示你有权提交该内容，并同意以该许可证发布。

引用第三方代码、字体、图片、题面或数据时，必须：

- 确认许可证兼容；
- 更新 third-party.md 和必要的版权文件；
- 不删除原有版权声明；
- 不把专有字体或未授权题面打包进仓库。

字体许可与分发边界见 [public/fonts/README.md](public/fonts/README.md) 与 [public/fonts/OFL-1.1.txt](public/fonts/OFL-1.1.txt)。

## 最后

如果你只能做一件事：请提交一个**范围小、能复现、能说明测试结果**的 PR。维护者时间有限，清晰的小改动比庞大的“全能 PR”更有机会被处理。
