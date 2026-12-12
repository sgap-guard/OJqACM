# 修复 Windows 本机判题 C/C++ 运行时间不显示与含 MinGW 冷启动开销

### 用户原始 QUERY
> 修复在windows下判题时运行时间c/c++有时不显示（例如耗时非常短）或含有mingw冷启动的额外耗时的bug

### 明确调整
- 2026-12-12 23:53 用户补充：继续优化 Windows 上的运行时间，参照“A0001 在 Linux 上只需要 2（ms）”，希望 Windows 报告值再接近该水平、不要偏大。

### 需求清单
- r1（must，content_quality）：Windows 本机进程判题下，C/C++ 每次完成的测试点/提交都要有运行时间，极短程序（<1 ms 级）不能再显示成「—」。
- r2（must，content_quality）：统计的运行时间只反映选手程序本身，不能包含 MinGW 运行时/CRT 与进程创建等判题环境固定开销。
- r3（must，content_quality）：Linux isolate 计时口径与判定不受影响；TLE/MLE/RE 等判定不能因为修复而误判或放宽到不合理程度。
- r4（must，content_quality，2026-12-12 23:53 补充）：Windows 上极短程序（如 A0001「输出 Hello World」）的报告时间要稳定在小几 ms 量级、接近 Linux 的 2 ms，不因调度抖动偶尔蹦到 6 ms 以上。
- r6（must，content_quality，2026-12-13 00:08 补充）：判断 Linux 上是否也会因时间四舍五入而出现「时间不显示」，有则修。
- r5（must，delivery，2026-12-13 00:02 补充，00:06 修正区间）：在 README 写明「Windows 的 MinGW 冷启动开销导致运行耗时比 Linux 高，属正常现象，一般高出 **5–50 ms** 均为正常情况」；原写 10–100 ms，用户认为太宽松，已收紧。

## 环境理解
- 仓库：本机 `D:\OJqACM`（零依赖 Node，`node v22.22.3`，编译器 `D:\mingw64\bin\g++.exe` / `gcc.exe`），后端 `local`（Windows 不启用 isolate）。
- 上一提交 `5b6aa5f`（“排除 Windows 判题进程启动开销”）把计时起点改成 Node `spawn` 事件、终点改成 `exit` 事件。实测该做法有缺陷：`spawn` 事件回调被事件循环推迟（本机实测 spawn 事件距 spawn 调用 35–105 ms），对极短程序 `spawn`→`exit` 仅 0.2–1.8 ms，`Math.round` 后为 0，前端 `fmtTime(0)` 直接显示「—」；对较长程序则反向少报（`slow.exe` 实际 300 ms，仅测到 240 ms 级）。
- 实测（文件 stdio，与本项目判题一致）：从 `spawn()` 返回后立即计时到 `exit`，空 main 程序约 15–17 ms，单纯 A+B 约 13–18 ms，忙等 300 ms 的程序约 325–345 ms。这 15 ms 级即 MinGW CRT/DLL 加载等固定开销（`spawn` 调用本身的 38–160 ms 已被排除）。

## 规划及进度
### 当前计划
- [x] 复现并定位：`spawn` 事件时间戳不可靠导致 0 ms / 少报
- [x] 改用「spawn 返回即计时」+ 同编译器空 main 程序实测启动基线并扣除
- [x] 定位并修掉第二处虚增：`tasklist` 采样在启动瞬间同步阻塞主线程约 40 ms
- [x] 前端 `fmtTime` 兜底（&lt;1 ms 显示 `&lt;1 ms`，仅未知才显示「—」）
- [x] 同步 README 计时口径说明
- [x] 用真实判题链路（`judge.runOnce`）核验 C/C++、忙等程序、TLE、MLE/OLE/RE、Python/Java、栈限制
- [x] 抖动抑制：年 25 ms 以内的 C/C++ 测试点最多重跑 2 次取更小净耗时（对应 r4）
- [x] 用 A0001 真实 5 个测试点连跑 6 轮，确认提交值稳定在 1–4 ms（r4）

### 未解决项与下一步
- 用户 2026-12-13 00:12 明确要求「提交 commit 并提交」，已完成：本地提交 `c502349`（README.md、lib/isolate.js、lib/judge.js、public/app.js 四个文件），并 `git push origin main` 成功（`5b6aa5f..c502349`，AtomGit 侧 hook PASSED）。工作文档 `task-judge-timing-windows.md` 未纳入提交，仍为 untracked。
- [x] README 5.3 B 段已新增「平台差异（正常现象）」条目，按用户口径写明 5–50 ms 差距属正常（r5，原 10–100 ms 已按 00:06 反馈收紧）。
- 新代码需重启服务才生效：`data/submissions.json` 里 A0001 现存的 28 ms 记录（`af5ab1184245`，23:51）是旧进程跑旧计数逻辑产生的，重启后再提交才会看到新值。（该判断基于当时无 node 进程监听 28500、且新代码在本机实测 1–4 ms）
- 已知未变化项：Windows 用 `tasklist` 采样对极短程序本来就取不到内存峰值（HEAD 与新版对「400 MB 快分配」程序都没判出 MLE），本次未改采样机制。

## 关键证据及证据分析
- `lib/judge.js:464-465`：`proc.on('spawn')` 设起点、`proc.on('exit')` 设终点。
- 实测脚本（临时目录 `ojtime`）：probe2 显示 `call->spawn≈92–105 ms`、`spawn->exit=0.2–1.8 ms`；probe3 显示 `spawn()返回->exit`：空 main 15–17 ms、A+B 13–18 ms、忙等 300 ms 为 325–345 ms。

## 工具使用与问题反馈
- 工作目录为 `D:\OJqACM`（git 仓库）。历史偏好是只本地 commit 不 push，但本次用户明确要求推送，已执行 `git push origin main` 成功（`5b6aa5f..c502349`）；旧提交 `555d0f9`、`aab2f66` 等仍未推送。
- 定位过程用了临时脚本（`Temp\ojtime` 下 probe1–probe5、harness2–harness5），比对基线时短暂把 HEAD 版 judge.js 拷成 `lib/.judge_head_probe.js`，比对完已删除。

## 修复内容与实测结果
- `lib/judge.js`：计时起点改为 `spawn()` 返回后立即取 `hrtime`（不再用会被事件循环推迟的 `spawn` 事件）；终点仍为 `exit`；Windows 首次内存采样由「启动即采」推迟到 120 ms，避免 `tasklist` 的同步 `CreateProcess` 阻塞主线程把 `exit` 推迟；新增 `cxxBuildArgs()`、`measureLaunchOnceMs()`、`measureLaunchOverheadMs()`（空 main + 同编译器/标准 + 同样 stdio 空跑 5 次取最小值，按语言+标准+编译器路径进程内缓存），C/C++ 扣除基线后至少记 1 ms；TLE 判定改用扣除后的时间，容差在有大基线时降为 100 ms；补一次退出后的输出体积检查，避免延迟采样期间超量输出被截断后误判 WA。
- `public/app.js`：`fmtTime` 只在未知或负数时显示「—」，`ms < 1` 显示 `<1 ms`。
- `README.md`：重写 5.3 中 isolate 与本机进程两条计时口径，并说明 Windows 首次采样推迟的原因。
- 实测（`judge.runOnce`，本机 Node v22.22.3、`D:\mingw64`）：C++ A+B 1 ms（修复前 0 ms→前端「—」）、C 1 ms、C++ 忙等 300 ms 记 305–314 ms、死循环按 500 ms 限判 TLE（≈1111 ms 终止）、Python A+B 57–73 ms、Java A+B 416–493 ms；`stackLimitKB=1024` 正常；第二轮同语言提交不再重复编译校准程序（墙钟由 ~3.2 s 降到 ~2.0 s）。
- 无回归验证：同一「快分配 400 MB」程序在 HEAD 与新版下都未判 MLE（`tasklist` 采样对短程序本就取不到峰值），说明本次改动没有削弱既有 MLE 判定。

## Linux 计时四舍五入（r6）判定与修复
- 结论：会。`lib/isolate.js` 原先用 `Math.round(toNum(meta.time) * 1000)`，而 isolate 的 `meta.time` 是秒且只到毫秒精度，CPU 时间不足 0.5 ms 的运行（如 A0001「输出 Hello World」）被写成 `0.000`，四舍五入后 `timeMs = 0`；旧版前端 `fmtTime` 把 0 当「没有数据」→ 显示「—」。（前端兜底已在 r1 修成 `<1 ms`，但存储值仍为 0，与「未知」混淆。）
- 修复：`lib/isolate.js` 新增 `timeMsOfMeta()`：`time` 存在且可解析时返回 `Math.max(1, Math.round(n * 1000))`（与 Windows 本机后端「至少 1 ms」一致），只有 `time` 缺失/空/非数值才返回 0（真未知）；`execInBox` 改用该函数。`lib/judge.js` 顺手修正：`spawnError`（启动失败、没有任何运行）时 `timeMs` 保留 0，不被「至少 1 ms」兜底记成 1 ms。
- 验证（函数级，从源码提取函数体后测 14 组输入）：`0.000/0.0004/0.0006/0.001/0/"0" -> 1`；`0.499 -> 499`、`0.500 -> 500`、`1.234 -> 1234`；`{} / '' / 'abc' / null / undefined -> 0`；旧写法在计时路径上已无残留。

## 抖动抑制（r4）补充证据
- `probe7`（Hello World，同 stdio，20 组）：单次净耗时 min 1.1 / p50 5.1 / p90 7.0 / max 10.5 ms；两次取较小值 min 1.1 / p50 2.7 / p90 5.4 / max 5.7 ms。
- `harness7`（A0001 真实 5 个测试点，连跑 6 轮）：各点 1–4 ms，提交值（各点取最大）1–4 ms，中位 3 ms；对照 Linux 的 2 ms 量级已基本对齐。
- 同轮回归：A+B 1 ms、C 2–3 ms、忙等 300 ms 仍为 308–311 ms（不触发重跑）、死循环 500 ms 限仍判 TLE、Python 64–87 ms、Java 448–456 ms、MLE/OLE/RE 判定不变。

## 中间产物与文档
- 复现与测量脚本：`C:\Users\SGAP\AppData\Local\Temp\ojtime\`（probe.js/probe2.js/probe3.js、t.exe、t0.exe、slow.exe、calib.exe、harness.js）。