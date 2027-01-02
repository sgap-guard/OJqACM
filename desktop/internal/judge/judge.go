// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

// Package judge 实现判题核心：队列、编译/运行、输出比对、特殊评判、isolate/WSL/本机执行器。
// 行为与 Node 版 lib/judge.js、lib/spj.js、lib/isolate.js 对齐。
package judge

import (
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"math"
	"math/big"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"

	"ojqacm/desktop/internal/store"
	"ojqacm/desktop/internal/ws"
)

// Options 判题器构造参数。
type Options struct {
	Logger *log.Logger
	Hub    *ws.Hub
	Notify func(user, typ, title, body, link string)
	Env    map[string]any
	// EnvFunc 若提供，则每次读取环境都调用它（桌面端用 envdetect 缓存探测结果）。
	EnvFunc func() map[string]any
}

type queueItem struct {
	kind string // judge | run
	sid  string
	run  *RunPayload
	done chan map[string]any
}

// Judge 判题器（队列串行执行，与 Node 版 pump 一致）。
type Judge struct {
	st      *store.Store
	logger  *log.Logger
	hub     *ws.Hub
	notify  func(user, typ, title, body, link string)
	runsDir string

	envMu   sync.RWMutex
	env     map[string]any
	envFunc func() map[string]any

	isoMu   sync.Mutex
	iso     isoState
	isoBusy map[int]bool
	isoSeq  int

	wslMu sync.Mutex
	wsl   wslState

	fallbackMu      sync.Mutex
	sandboxFallback string

	procMu      sync.Mutex
	activeProcs map[*procHandle]bool

	qMu     sync.Mutex
	queue   []queueItem
	working bool

	calibMu             sync.Mutex
	launchOverheadCache map[string]float64
}

// New 构造判题器。
func New(st *store.Store, opts Options) *Judge {
	if opts.Logger == nil {
		opts.Logger = log.New(io_Discard{}, "", 0)
	}
	env := opts.Env
	if env == nil {
		env = map[string]any{}
	}
	j := &Judge{
		st:                  st,
		logger:              opts.Logger,
		hub:                 opts.Hub,
		notify:              opts.Notify,
		runsDir:             filepath.Join(st.DataDir(), "runs"),
		env:                 env,
		envFunc:             opts.EnvFunc,
		isoBusy:             map[int]bool{},
		activeProcs:         map[*procHandle]bool{},
		launchOverheadCache: map[string]float64{},
	}
	_ = os.MkdirAll(j.runsDir, 0o755)
	if runtime.GOOS == "linux" {
		j.isoMu.Lock()
		j.probeNativeIsolateLocked(true)
		j.isoMu.Unlock()
	}
	return j
}

type io_Discard struct{}

func (io_Discard) Write(p []byte) (int, error) { return len(p), nil }

func (j *Judge) logf(format string, args ...any) {
	if j.logger != nil {
		j.logger.Printf(format, args...)
	}
}

// Env 返回当前探测到的编译器环境（/api/env 结构）。
func (j *Judge) Env() map[string]any {
	j.envMu.RLock()
	fn := j.envFunc
	env := j.env
	j.envMu.RUnlock()
	if fn != nil {
		if v := fn(); v != nil {
			return v
		}
	}
	return env
}

// SetEnv 更新编译器环境（设置页保存路径后调用，对应 Node judge.updateEnv）。
func (j *Judge) SetEnv(env map[string]any) {
	if env == nil {
		env = map[string]any{}
	}
	j.envMu.Lock()
	j.env = env
	j.envMu.Unlock()
}

// Shutdown 杀掉所有活动判题子进程（应用退出时调用）。
func (j *Judge) Shutdown() {
	j.killAllProcs()
}

/* ---------------- 执行后端 ---------------- */

func nodePlatform() string {
	switch runtime.GOOS {
	case "windows":
		return "win32"
	case "linux":
		return "linux"
	case "darwin":
		return "darwin"
	}
	return runtime.GOOS
}

// ActiveBackend 当前实际使用的后端：'isolate' 或 'local'。
// Linux 上检测到 isolate 可用就用 isolate；Windows 默认使用本机进程（与 Node 网页版同速，避免每次
// wsl.exe 启动开销），仅显式设置 OJQ_SANDBOX=wsl（或 isolate）时才启用 WSL2 isolate；
// OJQ_SANDBOX=local 强制使用本机进程。
func (j *Judge) ActiveBackend() string {
	mode := strings.ToLower(strings.TrimSpace(os.Getenv("OJQ_SANDBOX")))
	if mode == "local" {
		return "local"
	}
	forceIsolate := mode == "wsl" || mode == "isolate"
	switch runtime.GOOS {
	case "linux":
		j.isoMu.Lock()
		j.probeNativeIsolateLocked(false)
		ok := j.iso.Available
		j.isoMu.Unlock()
		if ok {
			return "isolate"
		}
	case "windows":
		if forceIsolate {
			j.wslMu.Lock()
			j.probeWSLLocked(false)
			ok := j.wsl.Available
			j.wslMu.Unlock()
			if ok {
				return "isolate"
			}
		}
	}
	return "local"
}

func (j *Judge) getFallback() string {
	j.fallbackMu.Lock()
	defer j.fallbackMu.Unlock()
	return j.sandboxFallback
}

func (j *Judge) setFallback(v string) {
	j.fallbackMu.Lock()
	j.sandboxFallback = v
	j.fallbackMu.Unlock()
}

// SandboxState 与 Node judge.sandboxState 兼容的状态结构（backend=isolate|local）。
func (j *Judge) SandboxState() map[string]any {
	backend := j.ActiveBackend()
	var isoInfo map[string]any
	runner := "local"
	if runtime.GOOS == "windows" {
		j.wslMu.Lock()
		w := j.wsl
		j.wslMu.Unlock()
		isoInfo = w.toIsoMap()
		if backend == "isolate" {
			runner = "wsl"
		}
	} else {
		j.isoMu.Lock()
		s := j.iso
		j.isoMu.Unlock()
		isoInfo = s.toMap()
		if backend == "isolate" {
			runner = "isolate"
		}
	}
	state := map[string]any{
		"mode":     backend,
		"backend":  backend,
		"platform": nodePlatform(),
		"isolate":  isoInfo,
		"fallback": j.getFallback(),
		"runner":   runner,
	}
	if runtime.GOOS == "windows" && backend == "isolate" {
		j.wslMu.Lock()
		state["wsl"] = map[string]any{
			"distro":  j.wsl.Distro,
			"version": j.wsl.Version,
			"cgMode":  j.wsl.CgMode,
		}
		j.wslMu.Unlock()
	}
	return state
}

// RefreshSandbox 重新探测 isolate（设置页「重新检测」用）。
func (j *Judge) RefreshSandbox() map[string]any {
	j.setFallback("")
	if runtime.GOOS == "linux" {
		j.isoMu.Lock()
		j.probeNativeIsolateLocked(true)
		j.isoMu.Unlock()
	} else if runtime.GOOS == "windows" {
		j.wslMu.Lock()
		j.probeWSLLocked(true)
		j.wslMu.Unlock()
	}
	return j.SandboxState()
}

// StandardsFor 某语言在当前 ENV 下可用的编译标准列表。
func (j *Judge) StandardsFor(lang string) []map[string]any {
	compilers := getCompilers(j.Env())
	if compilers == nil {
		return nil
	}
	c := asMap(compilers[lang])
	if c == nil {
		return nil
	}
	out := []map[string]any{}
	for _, m := range asMapSlice(c["standards"]) {
		if m != nil {
			out = append(out, m)
		}
	}
	return out
}

// ResolveStandard C/C++ 请求的最高标准不可用时自动使用下一档可用标准（与 Node resolveStandard 一致）。
func (j *Judge) ResolveStandard(lang, requested string) string {
	if !isCxxLangKey(lang) {
		return requested
	}
	standards := j.StandardsFor(lang)
	var selected map[string]any
	for _, s := range standards {
		if asString(s, "id") == requested {
			selected = s
			break
		}
	}
	if selected == nil || asBool(selected, "ok") {
		return requested
	}
	for _, s := range standards {
		if asBool(s, "ok") {
			return asString(s, "id")
		}
	}
	return requested
}

/* ---------------- 队列 ---------------- */

// EnqueueSubmission 把提交放入判题队列。
func (j *Judge) EnqueueSubmission(sid string) {
	j.qMu.Lock()
	j.queue = append(j.queue, queueItem{kind: "judge", sid: sid})
	j.qMu.Unlock()
	j.pump()
}

// RunOnce 把一次运行（自测）放入队列并等待结果。
func (j *Judge) RunOnce(req *RunPayload) map[string]any {
	done := make(chan map[string]any, 1)
	j.qMu.Lock()
	j.queue = append(j.queue, queueItem{kind: "run", run: req, done: done})
	j.qMu.Unlock()
	j.pump()
	return <-done
}

func (j *Judge) pump() {
	j.qMu.Lock()
	if j.working || len(j.queue) == 0 {
		j.qMu.Unlock()
		return
	}
	item := j.queue[0]
	j.queue = j.queue[1:]
	j.working = true
	j.qMu.Unlock()
	go func() {
		j.processItem(item)
		j.qMu.Lock()
		j.working = false
		more := len(j.queue) > 0
		j.qMu.Unlock()
		if more {
			j.pump()
		}
	}()
}

func (j *Judge) processItem(item queueItem) {
	if item.kind == "judge" {
		j.judgeSubmission(item.sid)
		return
	}
	if item.run != nil && item.done != nil {
		item.done <- j.executeRun(item.run)
	}
}

// QueueLength 队列长度（含正在判题的一条），对应 Node judge.queueLength。
func (j *Judge) QueueLength() int {
	j.qMu.Lock()
	defer j.qMu.Unlock()
	n := len(j.queue)
	if j.working {
		n++
	}
	return n
}

/* ---------------- 判题 ---------------- */

func cloneJSON(m map[string]any) map[string]any {
	if m == nil {
		return nil
	}
	b, err := json.Marshal(m)
	if err != nil {
		return nil
	}
	var out map[string]any
	if err := json.Unmarshal(b, &out); err != nil {
		return nil
	}
	return out
}

func (j *Judge) updateSubmission(sid string, fn func(sub map[string]any), save bool) {
	err := j.st.Update(func(st *store.State) error {
		for _, s := range st.Submissions {
			if s != nil && asString(s, "sid") == sid {
				fn(s)
				if save {
					return st.Save("submissions")
				}
				return nil
			}
		}
		return nil
	})
	if err != nil {
		j.logf("[judge] 保存提交记录失败: %v", err)
	}
}

func (j *Judge) judgeSubmission(sid string) {
	dir := filepath.Join(j.runsDir, sid)
	var session boxSession
	defer func() {
		if session != nil {
			j.releaseSession(session)
		}
		_ = os.RemoveAll(dir)
	}()
	if err := j.judgeInner(sid, dir, &session); err != nil {
		j.updateSubmission(sid, func(sub map[string]any) {
			sub["phase"] = "done"
			sub["status"] = "se"
			sub["errorMessage"] = err.Error()
			sub["judgedAt"] = store.NowISO()
		}, true)
	}
}

type subSnap struct {
	problemID string
	user      string
	lang      string
	std       string
	code      string
	listID    string
	o2        bool
	found     bool
}

func (j *Judge) snapshotSub(sid string) subSnap {
	var snap subSnap
	j.st.View(func(st *store.State) {
		for _, s := range st.Submissions {
			if s == nil || asString(s, "sid") != sid {
				continue
			}
			snap.found = true
			snap.problemID = asString(s, "problemId")
			snap.user = asString(s, "user")
			snap.lang = asString(s, "lang")
			snap.std = asString(s, "std")
			snap.code = asString(s, "code")
			snap.listID = asString(s, "listId")
			snap.o2 = true
			if v, ok := s["o2"]; ok {
				if b, isB := v.(bool); isB {
					snap.o2 = b
				}
			}
			break
		}
	})
	return snap
}

func (j *Judge) cloneProblem(problemID string) map[string]any {
	var out map[string]any
	j.st.View(func(st *store.State) {
		p := st.GetProblem(problemID)
		if p != nil {
			out = cloneJSON(p)
		}
	})
	return out
}

func (j *Judge) judgeInner(sid, dir string, sessionOut *boxSession) error {
	snap := j.snapshotSub(sid)
	if !snap.found {
		return nil
	}
	problem := j.cloneProblem(snap.problemID)
	if problem == nil {
		j.updateSubmission(sid, func(sub map[string]any) {
			sub["phase"] = "done"
			sub["status"] = "se"
			sub["errorMessage"] = "题目不存在"
			sub["judgedAt"] = store.NowISO()
		}, true)
		return nil
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	j.updateSubmission(sid, func(sub map[string]any) {
		sub["phase"] = "compiling"
		sub["status"] = ""
		sub["cases"] = []any{}
		sub["judgedBy"] = "local"
	}, true)

	backend := j.ActiveBackend()
	judgedBy := "local"
	var session boxSession
	if backend == "isolate" && isolateCapable(snap.lang) {
		blocked := j.isolateLangProblem(snap.lang)
		if blocked != "" {
			return errors.New("isolate 沙箱不可用：" + blocked)
		}
		s, err := j.openSandboxSession()
		if err != nil {
			reason := err.Error()
			j.setFallback(reason)
			return errors.New("isolate 沙箱不可用：" + reason)
		}
		j.setFallback("")
		session = s
		*sessionOut = s
	}
	if session != nil {
		judgedBy = "isolate"
	}

	stackLimitKB := int(math.Max(0, numOrZeroFalsy(problem["stackLimitKB"], 0)))
	compStart := time.Now()
	var out compileOutcome
	if session != nil {
		out = j.compileInIsolate(session, snap.lang, snap.std, snap.code, snap.o2, stackLimitKB)
	} else {
		out = j.compileSubmission(snap.lang, snap.std, snap.code, snap.o2, dir, stackLimitKB)
	}
	if !out.Ok {
		elapsed := time.Since(compStart).Milliseconds()
		j.updateSubmission(sid, func(sub map[string]any) {
			sub["phase"] = "done"
			sub["status"] = "ce"
			sub["compileError"] = out.Error
			sub["timeMs"] = int(elapsed)
			sub["memoryKB"] = 0
			sub["cases"] = []any{}
			sub["judgedAt"] = store.NowISO()
			sub["judgedBy"] = judgedBy
		}, true)
		return nil
	}

	j.updateSubmission(sid, func(sub map[string]any) {
		sub["phase"] = "running"
		sub["judgedBy"] = judgedBy
	}, true)

	tests := testsOf(problem)
	if len(tests) == 0 {
		return errors.New("题目没有测试数据")
	}
	pointsList := distributePoints(tests)
	special := isSpecial(problem)
	cases := make([]map[string]any, 0, len(tests))
	for i, test := range tests {
		var res map[string]any
		if session != nil {
			res = j.runOneTestSandbox(sandboxTestOpts{
				Problem: problem, Lang: snap.lang, Std: snap.std, Session: session,
				Test: test, Index: i + 1, Custom: false, Raw: special,
			})
		} else {
			res = j.runOneTest(runLocalOpts{
				Problem: problem, Lang: snap.lang, Std: snap.std, Dir: dir, Ctx: out.Ctx,
				Test: test, Index: i + 1, Custom: false, Raw: special,
			})
		}
		res["points"] = pointsList[i]
		cases = append(cases, res)
	}
	if special {
		j.applySpecialToCases(problem, tests, cases, dir)
	}
	j.finalizeSubmission(sid, snap.problemID, snap.user, snap.listID, cases, pointsList)
	return nil
}

func testsOf(problem map[string]any) []map[string]any {
	raw := asSlice(problem["tests"])
	if len(raw) == 0 {
		raw = asSlice(problem["samples"])
	}
	if len(raw) > 100 {
		raw = raw[:100]
	}
	out := make([]map[string]any, 0, len(raw))
	for _, x := range raw {
		if m := asMap(x); m != nil {
			out = append(out, m)
		} else {
			out = append(out, map[string]any{})
		}
	}
	return out
}

// finalizeSubmission 汇总并落盘（沙箱与本地两条路径共用）。
func (j *Judge) finalizeSubmission(sid, problemID, user, listID string, cases []map[string]any, pointsList []int) {
	cleaned := make([]map[string]any, 0, len(cases))
	passCount := 0
	maxScore := 0
	for _, p := range pointsList {
		maxScore += p
	}
	score := 0
	status := "ac"
	maxTime := 0
	maxMem := 0
	for _, c := range cases {
		cp := map[string]any{}
		for k, v := range c {
			if k == "outputText" {
				continue
			}
			cp[k] = v
		}
		cleaned = append(cleaned, cp)
		st := asString(c, "status")
		if st == "ac" {
			passCount++
			idx := asInt(c["idx"], 0) - 1
			if idx >= 0 && idx < len(pointsList) {
				score += pointsList[idx]
			}
		} else if status == "ac" {
			status = st
		}
		if tm := asInt(c["timeMs"], 0); tm > maxTime {
			maxTime = tm
		}
		if mem := asInt(c["memoryKB"], 0); mem > maxMem {
			maxMem = mem
		}
	}
	totalCount := len(cases)
	j.updateSubmission(sid, func(sub map[string]any) {
		sub["cases"] = cleaned
		sub["totalCount"] = totalCount
		sub["passCount"] = passCount
		sub["maxScore"] = maxScore
		sub["score"] = score
		sub["status"] = status
		sub["timeMs"] = maxTime
		sub["memoryKB"] = maxMem
		sub["phase"] = "done"
		sub["judgedAt"] = store.NowISO()
	}, true)

	if user != "" {
		label := strings.ToUpper(status)
		title := "判题完成：" + label + " · " + problemID
		body := fmt.Sprintf("%d/%d 测试点通过", passCount, totalCount)
		if score != 0 {
			body += fmt.Sprintf(" · 得分 %d", score)
		}
		j.safeNotify(user, "judge", title, body, "#/submission/"+sid)
	}
	j.safeBroadcast(listID, map[string]any{"reason": "judge", "sid": sid})
}

func (j *Judge) safeNotify(user, typ, title, body, link string) {
	if j.notify == nil {
		return
	}
	defer func() { _ = recover() }()
	j.notify(user, typ, title, body, link)
}

func (j *Judge) safeBroadcast(listID string, payload map[string]any) {
	if j.hub == nil {
		return
	}
	defer func() { _ = recover() }()
	j.hub.Broadcast(listID, payload)
}

// Rejudge 重置已有提交并重新入队（复用当前题目配置）。
func (j *Judge) Rejudge(sid string) bool {
	found := false
	err := j.st.Update(func(st *store.State) error {
		for _, s := range st.Submissions {
			if s == nil || asString(s, "sid") != sid {
				continue
			}
			s["phase"] = "queued"
			s["status"] = ""
			s["cases"] = []any{}
			s["score"] = 0
			s["maxScore"] = 0
			s["passCount"] = 0
			s["totalCount"] = 0
			s["timeMs"] = 0
			s["memoryKB"] = 0
			s["compileError"] = ""
			s["errorMessage"] = ""
			s["judgedAt"] = ""
			s["judgedBy"] = ""
			s["rejudgeCount"] = asInt(s["rejudgeCount"], 0) + 1
			found = true
			return st.Save("submissions")
		}
		return nil
	})
	if err != nil {
		j.logf("[judge] 保存提交记录失败: %v", err)
	}
	if found {
		j.EnqueueSubmission(sid)
	}
	return found
}

/* ---------------- 自测运行（/api/run） ---------------- */

// RunPayload 自测运行参数。
type RunPayload struct {
	Problem  map[string]any
	RunTests []map[string]any
	Lang     string
	Std      string
	Code     string
	O2       bool
}

func randBase36(n int) string {
	const chars = "0123456789abcdefghijklmnopqrstuvwxyz"
	out := make([]byte, n)
	for i := range out {
		num, err := rand.Int(rand.Reader, big.NewInt(int64(len(chars))))
		if err != nil {
			out[i] = '0'
			continue
		}
		out[i] = chars[num.Int64()]
	}
	return string(out)
}

func (j *Judge) executeRun(req *RunPayload) map[string]any {
	dir := filepath.Join(j.runsDir, "run-"+strconv.FormatInt(time.Now().UnixMilli(), 10)+"-"+randBase36(6))
	_ = os.MkdirAll(dir, 0o755)
	var session boxSession
	defer func() {
		if session != nil {
			j.releaseSession(session)
		}
		_ = os.RemoveAll(dir)
	}()

	backend := j.ActiveBackend()
	judgedBy := "local"
	if backend == "isolate" && isolateCapable(req.Lang) {
		blocked := j.isolateLangProblem(req.Lang)
		if blocked != "" {
			return map[string]any{"ok": false, "compileError": "isolate 沙箱不可用：" + blocked, "cases": []any{}}
		}
		s, err := j.openSandboxSession()
		if err != nil {
			reason := err.Error()
			j.setFallback(reason)
			return map[string]any{"ok": false, "compileError": "isolate 沙箱不可用：" + reason, "cases": []any{}}
		}
		j.setFallback("")
		session = s
		judgedBy = "isolate"
	}

	stackLimitKB := int(math.Max(0, numOrZeroFalsy(req.Problem["stackLimitKB"], 0)))
	var out compileOutcome
	if session != nil {
		out = j.compileInIsolate(session, req.Lang, req.Std, req.Code, req.O2, stackLimitKB)
	} else {
		out = j.compileSubmission(req.Lang, req.Std, req.Code, req.O2, dir, stackLimitKB)
	}
	if !out.Ok {
		return map[string]any{"ok": false, "compileError": out.Error, "cases": []any{}}
	}
	tests := req.RunTests
	if len(tests) > 20 {
		tests = tests[:20]
	}
	cases := make([]map[string]any, 0, len(tests))
	for i, test := range tests {
		custom := asBool(test, "custom")
		var res map[string]any
		if session != nil {
			res = j.runOneTestSandbox(sandboxTestOpts{
				Problem: req.Problem, Lang: req.Lang, Std: req.Std, Session: session,
				Test: test, Index: i + 1, Custom: custom,
			})
		} else {
			res = j.runOneTest(runLocalOpts{
				Problem: req.Problem, Lang: req.Lang, Std: req.Std, Dir: dir, Ctx: out.Ctx,
				Test: test, Index: i + 1, Custom: custom,
			})
		}
		cases = append(cases, res)
	}
	failStatus := ""
	maxTime := 0
	maxMem := 0
	for _, c := range cases {
		st := asString(c, "status")
		if st != "ac" && st != "ok" && failStatus == "" {
			failStatus = st
		}
		if tm := asInt(c["timeMs"], 0); tm > maxTime {
			maxTime = tm
		}
		if mem := asInt(c["memoryKB"], 0); mem > maxMem {
			maxMem = mem
		}
	}
	status := "ac"
	if failStatus != "" {
		status = failStatus
	}
	return map[string]any{
		"ok":       true,
		"judgedBy": judgedBy,
		"cases":    cases,
		"status":   status,
		"timeMs":   maxTime,
		"memoryKB": maxMem,
	}
}

var _ = regexp.MustCompile
