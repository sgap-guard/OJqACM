// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package judge

import (
	"bytes"
	"fmt"
	"io"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"time"

	"ojqacm/desktop/internal/langs"
)

const (
	isWindows          = runtime.GOOS == "windows"
	compileTimeoutMs   = 30000
	maxCaptureBytes    = 1024 * 1024
	remeasureMaxMs     = 25
	remeasureTargetMs  = 3
	remeasureMaxExtra  = 2
	pollMsWindows      = 100
	pollMsUnix         = 50
	firstSampleDelayMs = 120
)

var oomRe = mustCompileCI("OutOfMemoryError|MemoryError|Cannot allocate memory|std::bad_alloc")

func mustCompileCI(expr string) *regexp.Regexp {
	return regexp.MustCompile("(?i)" + expr)
}

// baseEnv 只保留与 lib/judge.js 相同的白名单环境变量。
func baseEnv() map[string]string {
	keys := []string{"PATH", "HOME", "LANG", "LC_ALL", "TMPDIR", "USER"}
	if isWindows {
		keys = []string{"PATH", "Path", "SystemRoot", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "USERPROFILE", "USERNAME", "PATHEXT", "COMSPEC", "HOME", "LANG"}
	}
	env := map[string]string{}
	for _, k := range keys {
		if v, ok := os.LookupEnv(k); ok {
			env[k] = v
		}
	}
	if _, ok := env["PATH"]; !ok {
		if v, ok := os.LookupEnv("Path"); ok {
			env["PATH"] = v
		}
	}
	return env
}

func fullProcessEnv() map[string]string {
	env := map[string]string{}
	for _, kv := range os.Environ() {
		if i := strings.IndexByte(kv, '='); i > 0 {
			env[kv[:i]] = kv[i+1:]
		}
	}
	return env
}

func envSlice(env map[string]string) []string {
	out := make([]string, 0, len(env))
	for k, v := range env {
		out = append(out, k+"="+v)
	}
	return out
}

func mergeEnv(base map[string]string, extra ...string) map[string]string {
	out := make(map[string]string, len(base)+len(extra)/2)
	for k, v := range base {
		out[k] = v
	}
	for i := 0; i+1 < len(extra); i += 2 {
		out[extra[i]] = extra[i+1]
	}
	return out
}

type execOpts struct {
	Cwd     string
	Env     map[string]string // nil 表示继承当前进程完整环境；非 nil 表示精确使用该环境
	Timeout int               // 毫秒；0 使用 compileTimeoutMs
}

type execResult struct {
	Code       int
	Signal     *int
	TimedOut   bool
	SpawnError bool
	Stdout     string
	Stderr     string
}

// cappedBuffer 写入直到上限，超出部分丢弃（对应 Node 的 outSize < 1MB 判断）。
type cappedBuffer struct {
	buf bytes.Buffer
	cap int
}

func (c *cappedBuffer) Write(p []byte) (int, error) {
	if c.cap <= 0 {
		c.cap = maxCaptureBytes
	}
	room := c.cap - c.buf.Len()
	if room > 0 {
		if len(p) <= room {
			c.buf.Write(p)
		} else {
			c.buf.Write(p[:room])
		}
	}
	return len(p), nil
}

func (c *cappedBuffer) Bytes() []byte { return c.buf.Bytes() }

func (c *cappedBuffer) String() string { return c.buf.String() }

// procHandle 包装一个已启动的子进程（Windows 额外持有 Job Object）。
type procHandle struct {
	cmd    *exec.Cmd
	pid    int
	job    uintptr
	mu     sync.Mutex
	closed bool
}

func newProcHandle(c *exec.Cmd) *procHandle {
	return &procHandle{cmd: c, pid: c.Process.Pid}
}

func (h *procHandle) killTree() {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.closed {
		return
	}
	platformKill(h)
}

func (h *procHandle) closeHandle() {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.closed {
		return
	}
	h.closed = true
	platformClose(h)
}

func (j *Judge) trackProc(h *procHandle) {
	j.procMu.Lock()
	j.activeProcs[h] = true
	j.procMu.Unlock()
}

func (j *Judge) untrackProc(h *procHandle) {
	j.procMu.Lock()
	delete(j.activeProcs, h)
	j.procMu.Unlock()
}

func (j *Judge) killAllProcs() {
	j.procMu.Lock()
	list := make([]*procHandle, 0, len(j.activeProcs))
	for h := range j.activeProcs {
		list = append(list, h)
	}
	j.procMu.Unlock()
	for _, h := range list {
		h.killTree()
	}
}

// execCapture 运行命令并收集 stdout/stderr（各上限 1MB），超时强杀进程树。
func (j *Judge) execCapture(name string, args []string, opts execOpts) execResult {
	timeout := opts.Timeout
	if timeout <= 0 {
		timeout = compileTimeoutMs
	}
	if name == "" {
		return execResult{Code: -1, Stderr: "\nexec: no command", SpawnError: true}
	}
	c := exec.Command(name, args...)
	if opts.Cwd != "" {
		c.Dir = opts.Cwd
	}
	if opts.Env != nil {
		c.Env = envSlice(opts.Env)
	}
	prepareSpawn(c)
	var outBuf, errBuf cappedBuffer
	c.Stdout = &outBuf
	c.Stderr = &errBuf
	if err := c.Start(); err != nil {
		return execResult{Code: -1, Stderr: "\n" + err.Error(), SpawnError: true}
	}
	h := newProcHandle(c)
	j.trackProc(h)
	attachJob(h)
	done := make(chan error, 1)
	go func() { done <- c.Wait() }()
	timer := time.NewTimer(time.Duration(timeout) * time.Millisecond)
	defer timer.Stop()
	timedOut := false
	var waitErr error
	select {
	case waitErr = <-done:
	case <-timer.C:
		timedOut = true
		h.killTree()
		waitErr = <-done
	}
	j.untrackProc(h)
	h.closeHandle()
	code, sig := exitStatusOf(c.ProcessState, waitErr)
	return execResult{
		Code:     code,
		Signal:   sig,
		TimedOut: timedOut,
		Stdout:   decodeBuffer(outBuf.Bytes()),
		Stderr:   decodeBuffer(errBuf.Bytes()),
	}
}

func exitStatusOf(ps *os.ProcessState, err error) (int, *int) {
	if ps == nil {
		if err != nil {
			return -1, nil
		}
		return 0, nil
	}
	code, signaled := exitCodeOf(ps)
	if signaled {
		return -1, intPtr(1)
	}
	return code, nil
}

func intPtr(v int) *int { return &v }

func readFileCapped(fp string, cap int64) []byte {
	f, err := os.Open(fp)
	if err != nil {
		return nil
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		return nil
	}
	size := st.Size()
	if size > cap {
		size = cap
	}
	if size <= 0 {
		return nil
	}
	buf := make([]byte, size)
	n, _ := io.ReadFull(f, buf)
	return buf[:n]
}

type warmResult struct {
	memKB     int
	elapsedMs float64
}

// warmupProgram 把程序空跑一次（输出丢弃），排掉 Windows 首次执行的扫描/加载开销。
func (j *Judge) warmupProgram(name string, args []string, env map[string]string, cwd string, timeoutMs int) warmResult {
	limit := timeoutMs
	if limit < 1000 {
		limit = 1000
	}
	if limit > 5000 {
		limit = 5000
	}
	c := exec.Command(name, args...)
	c.Dir = cwd
	c.Env = envSlice(env)
	prepareSpawn(c)
	started := time.Now()
	if err := c.Start(); err != nil {
		return warmResult{}
	}
	h := newProcHandle(c)
	j.trackProc(h)
	attachJob(h)
	memKB := j.readMemoryKBSync(h.pid)
	done := make(chan error, 1)
	go func() { done <- c.Wait() }()
	timer := time.NewTimer(time.Duration(limit) * time.Millisecond)
	defer timer.Stop()
	timedOut := false
	var waitErr error
	select {
	case waitErr = <-done:
	case <-timer.C:
		timedOut = true
		h.killTree()
		waitErr = <-done
	}
	j.untrackProc(h)
	h.closeHandle()
	elapsed := 0.0
	if !timedOut && waitErr == nil || (!timedOut && c.ProcessState != nil) {
		elapsed = time.Since(started).Seconds() * 1000
	}
	return warmResult{memKB: memKB, elapsedMs: elapsed}
}

// measureLaunchOnceMs 用与正式判题相同的 stdio 方式跑一次空程序，返回启动到退出的毫秒数。
func measureLaunchOnceMs(exe, cwd string) float64 {
	inFile := filepath.Join(cwd, "calib.in")
	outFile := filepath.Join(cwd, "calib.out")
	errFile := filepath.Join(cwd, "calib.err")
	if err := os.WriteFile(inFile, nil, 0o644); err != nil {
		return 0
	}
	inF, err := os.Open(inFile)
	if err != nil {
		return 0
	}
	outF, err := os.Create(outFile)
	if err != nil {
		inF.Close()
		return 0
	}
	errF, err := os.Create(errFile)
	if err != nil {
		inF.Close()
		outF.Close()
		return 0
	}
	c := exec.Command(exe)
	c.Dir = cwd
	c.Stdin = inF
	c.Stdout = outF
	c.Stderr = errF
	hideWindow(c)
	if err := c.Start(); err != nil {
		inF.Close()
		outF.Close()
		errF.Close()
		return 0
	}
	started := time.Now()
	_ = inF.Close()
	_ = outF.Close()
	_ = errF.Close()
	done := make(chan float64, 1)
	go func() {
		_ = c.Wait()
		done <- time.Since(started).Seconds() * 1000
	}()
	select {
	case ms := <-done:
		return ms
	case <-time.After(5 * time.Second):
		_ = c.Process.Kill()
		<-done
		return 0
	}
}

// measureLaunchOverheadMs 返回该语言在本机的启动基线（毫秒）；仅 Windows 的 C/C++ 使用。
func (j *Judge) measureLaunchOverheadMs(langKey, std string, stackKB int) float64 {
	if !isWindows || (langKey != "c" && langKey != "cpp") {
		return 0
	}
	compilers := getCompilers(j.Env())
	g := asMap(compilers[langKey])
	if g == nil || !asBool(g, "ok") {
		return 0
	}
	gPath := asString(g, "path")
	key := langKey + "|" + std + "|" + gPath
	j.calibMu.Lock()
	if v, ok := j.launchOverheadCache[key]; ok {
		j.calibMu.Unlock()
		return v
	}
	j.calibMu.Unlock()

	base := 0.0
	dir, err := os.MkdirTemp("", "ojq-calib-")
	if err == nil {
		defer os.RemoveAll(dir)
		ext := "cpp"
		if langKey == "c" {
			ext = "c"
		}
		src := filepath.Join(dir, "calib."+ext)
		exe := filepath.Join(dir, "calib.exe")
		_ = os.WriteFile(src, []byte("int main(void) { return 0; }\n"), 0o644)
		r := j.execCapture(gPath, cxxBuildArgs(langKey, std, stackKB, src, exe, true), execOpts{Cwd: dir, Timeout: compileTimeoutMs})
		if r.Code == 0 {
			samples := []float64{}
			for i := 0; i < 5; i++ {
				ms := measureLaunchOnceMs(exe, dir)
				if i > 0 && ms > 0 {
					samples = append(samples, ms)
				}
			}
			if len(samples) > 0 {
				base = samples[0]
				for _, s := range samples[1:] {
					if s < base {
						base = s
					}
				}
			}
		}
	}
	j.calibMu.Lock()
	j.launchOverheadCache[key] = base
	j.calibMu.Unlock()
	return base
}

type runLocalOpts struct {
	Problem     map[string]any
	Lang        string
	Std         string
	Dir         string
	Ctx         *compileCtx
	Test        map[string]any
	Index       int
	Custom      bool
	Raw         bool
	NoRemeasure bool
}

func numOrZeroFalsy(v any, def float64) float64 {
	f, ok := toNumber(v)
	if !ok || math.IsNaN(f) || math.IsInf(f, 0) || f == 0 {
		return def
	}
	return f
}

func wrapStackLimit(cmd string, args []string, stackKB int) (string, []string, string) {
	if isWindows || stackKB <= 0 {
		return cmd, args, ""
	}
	if !prlimitAvailable() {
		return "", nil, "系统缺少 prlimit（util-linux），无法应用栈限制"
	}
	newArgs := append([]string{"--stack=" + fmt.Sprint(int(math.Round(float64(stackKB)))*1024), "--", cmd}, args...)
	return "prlimit", newArgs, ""
}

// runOneTest 单个测试点（含 Windows C/C++ 极短程序的抖动抑制重测）。
func (j *Judge) runOneTest(opts runLocalOpts) map[string]any {
	first := j.runOneTestOnce(opts)
	if !isWindows || opts.NoRemeasure {
		return first
	}
	if opts.Lang != "c" && opts.Lang != "cpp" {
		return first
	}
	if asInt(first["timeMs"], 0) > remeasureMaxMs {
		return first
	}
	switch asString(first, "status") {
	case "se", "re", "tle", "mle", "ole":
		return first
	}
	best := first
	status := asString(first, "status")
	for i := 0; i < remeasureMaxExtra && asInt(best["timeMs"], 0) > remeasureTargetMs; i++ {
		againOpts := opts
		againOpts.NoRemeasure = true
		again := j.runOneTestOnce(againOpts)
		if asString(again, "status") != status {
			break
		}
		if asInt(again["timeMs"], 0) >= asInt(best["timeMs"], 0) {
			break
		}
		best["timeMs"] = asInt(again["timeMs"], 0)
	}
	return best
}

// runOneTestOnce 单个测试点的一次完整运行。
func (j *Judge) runOneTestOnce(opts runLocalOpts) map[string]any {
	problem := opts.Problem
	langKey := opts.Lang
	lang := langs.ByID[langKey]
	tlBase := math.Max(100, numOrZeroFalsy(problem["timeLimit"], 1000))
	limitMs := int(math.Max(100, math.Round(tlBase*float64(lang.TimeMult))))
	memLimitMb := int(math.Max(16, numOrZeroFalsy(problem["memoryLimit"], 256)))
	memCapKB := 0
	if langKey == "c" || langKey == "cpp" || langKey == "go" {
		memCapKB = memLimitMb * 1024
	}
	stackLimitKB := int(math.Max(0, numOrZeroFalsy(problem["stackLimitKB"], 0)))
	startupOverheadMs := j.measureLaunchOverheadMs(langKey, opts.Std, stackLimitKB)
	startupAllowance := 50.0
	if isWindows {
		startupAllowance = 250
	}
	if startupOverheadMs > 0 {
		startupAllowance = 100
	}
	jvmLike := langKey == "java" || langKey == "kotlin" || langKey == "scala"
	hardExtra := 0.0
	if jvmLike {
		hardExtra = 800
	}
	if langKey == "csharp" || langKey == "mono" {
		hardExtra = 1500
	}
	hardLimitMs := int(math.Round(float64(limitMs) + 600 + hardExtra + startupOverheadMs))

	inFile := filepath.Join(opts.Dir, "case.in")
	outFile := filepath.Join(opts.Dir, "case.out")
	errFile := filepath.Join(opts.Dir, "case.err")
	input := ""
	if opts.Test != nil {
		input = asString(opts.Test, "input")
	}
	if err := os.WriteFile(inFile, []byte(input), 0o644); err != nil {
		return map[string]any{"idx": opts.Index, "status": "se", "timeMs": 0, "memoryKB": 0, "msg": "无法创建输入输出文件: " + err.Error()}
	}
	inF, err := os.Open(inFile)
	if err != nil {
		return map[string]any{"idx": opts.Index, "status": "se", "timeMs": 0, "memoryKB": 0, "msg": "无法创建输入输出文件: " + err.Error()}
	}
	outF, err := os.Create(outFile)
	if err != nil {
		inF.Close()
		return map[string]any{"idx": opts.Index, "status": "se", "timeMs": 0, "memoryKB": 0, "msg": "无法创建输入输出文件: " + err.Error()}
	}
	errF, err := os.Create(errFile)
	if err != nil {
		inF.Close()
		outF.Close()
		return map[string]any{"idx": opts.Index, "status": "se", "timeMs": 0, "memoryKB": 0, "msg": "无法创建输入输出文件: " + err.Error()}
	}
	closeFiles := func() {
		inF.Close()
		outF.Close()
		errF.Close()
	}

	compilers := getCompilers(j.Env())
	ctx := opts.Ctx
	var name string
	var args []string
	var env map[string]string
	if ctx != nil && ctx.Exe != "" {
		name = ctx.Exe
		args = []string{}
		env = baseEnv()
	} else if ctx != nil && ctx.Kind == "java" {
		javaPath := asString(asMap(compilers["java"]), "javaPath")
		name = javaPath
		jvmArgs := jvmExecArgs(memLimitMb, stackLimitKB)
		if ctx.JavaJar != "" {
			args = append(jvmArgs, "-jar", ctx.JavaJar)
		} else {
			args = append(jvmArgs, "-cp", ".", "Main")
		}
		env = baseEnv()
	} else if ctx != nil && ctx.Kind == "scala" {
		scala := asMap(compilers["scala"])
		name = asString(scala, "extraPath")
		if name == "" {
			name = "scala"
		}
		args = []string{"-classpath", ".", "Main"}
		env = baseEnv()
	} else if ctx != nil && ctx.RunCmd != "" {
		name = ctx.RunCmd
		args = append([]string{}, ctx.RunArgs...)
		if len(ctx.RunEnv) > 0 {
			env = ctx.RunEnv
		} else {
			env = baseEnv()
		}
	} else if langKey == "java" {
		javaPath := asString(asMap(compilers["java"]), "javaPath")
		name = javaPath
		args = append(jvmExecArgs(memLimitMb, stackLimitKB), "-cp", ".", "Main")
		env = baseEnv()
	} else {
		closeFiles()
		return map[string]any{"idx": opts.Index, "status": "se", "timeMs": 0, "memoryKB": 0, "msg": "判题上下文缺少运行命令"}
	}

	if stackLimitKB > 0 && !jvmLike {
		cmd2, args2, errMsg := wrapStackLimit(name, args, stackLimitKB)
		if errMsg != "" {
			closeFiles()
			return map[string]any{"idx": opts.Index, "status": "se", "timeMs": 0, "memoryKB": 0, "msg": errMsg}
		}
		name, args = cmd2, args2
	}

	warmMemKB := 0
	if opts.Index == 1 && !opts.NoRemeasure {
		warm := j.warmupProgram(name, args, env, opts.Dir, hardLimitMs)
		warmMemKB = warm.memKB
	}

	c := exec.Command(name, args...)
	c.Dir = opts.Dir
	c.Env = envSlice(env)
	c.Stdin = inF
	c.Stdout = outF
	c.Stderr = errF
	prepareSpawn(c)
	if err := c.Start(); err != nil {
		closeFiles()
		return map[string]any{"idx": opts.Index, "status": "se", "timeMs": 0, "memoryKB": 0, "msg": "无法启动程序: " + err.Error()}
	}
	spawnAt := time.Now()
	closeFiles()
	h := newProcHandle(c)
	j.trackProc(h)
	attachJob(h)
	// 与 Node 版计时口径对齐：起点取子进程已创建之后，并扣除 Go 侧建句柄/关联 Job 等固定开销，
	// 避免极短程序把固定开销算进程序耗时（会把几毫秒放大到数十毫秒甚至误触发重测）。
	setupMs := time.Since(spawnAt).Seconds() * 1000

	waitCh := make(chan waitResult, 1)
	go func() {
		waitErr := c.Wait()
		at := time.Now()
		code, sig := exitStatusOf(c.ProcessState, waitErr)
		waitCh <- waitResult{at: at, code: code, signaled: sig != nil}
		j.untrackProc(h)
		h.closeHandle()
	}()

	var mu sync.Mutex
	killReason := ""
	killAtMs := 0.0
	maxMemKB := warmMemKB
	stopped := false

	kill := func(reason string) {
		mu.Lock()
		if killReason != "" || stopped {
			mu.Unlock()
			return
		}
		killReason = reason
		killAtMs = time.Since(spawnAt).Seconds()*1000 - setupMs
		if killAtMs < 0 {
			killAtMs = 0
		}
		mu.Unlock()
		h.killTree()
	}
	checkOutputSize := func() {
		if st, err := os.Stat(outFile); err == nil && st.Size() > MaxOutputBytes {
			kill("ole")
		}
	}
	sampling := false
	sample := func() {
		mu.Lock()
		if sampling || stopped {
			mu.Unlock()
			return
		}
		sampling = true
		mu.Unlock()
		checkOutputSize()
		pid := h.pid
		go func() {
			mem := j.readMemoryKBAsync(pid)
			mu.Lock()
			if mem > maxMemKB {
				maxMemKB = mem
			}
			exceed := memCapKB > 0 && mem > memCapKB
			sampling = false
			ended := stopped
			mu.Unlock()
			if exceed && !ended {
				kill("mle")
			}
		}()
	}

	hardTimer := time.AfterFunc(time.Duration(hardLimitMs)*time.Millisecond, func() { kill("tle") })
	stopPoll := make(chan struct{})
	if isWindows {
		go func() {
			timer := time.NewTimer(firstSampleDelayMs * time.Millisecond)
			select {
			case <-stopPoll:
				timer.Stop()
				return
			case <-timer.C:
			}
			sample()
			ticker := time.NewTicker(pollMsWindows * time.Millisecond)
			defer ticker.Stop()
			for {
				select {
				case <-stopPoll:
					return
				case <-ticker.C:
					sample()
				}
			}
		}()
	} else {
		sample()
		go func() {
			ticker := time.NewTicker(pollMsUnix * time.Millisecond)
			defer ticker.Stop()
			for {
				select {
				case <-stopPoll:
					return
				case <-ticker.C:
					sample()
				}
			}
		}()
	}
	checkOutputSize()

	wr := <-waitCh
	elapsedMs := wr.at.Sub(spawnAt).Seconds()*1000 - setupMs
	if elapsedMs < 0 {
		elapsedMs = 0
	}
	hardTimer.Stop()
	close(stopPoll)
	mu.Lock()
	stopped = true
	killReasonNow := killReason
	killAt := killAtMs
	maxMem := maxMemKB
	mu.Unlock()

	outBuf := readFileCapped(outFile, MaxOutputBytes+1)
	actual := decodeBuffer(outBuf)
	if st, err := os.Stat(outFile); err == nil && st.Size() > MaxOutputBytes && killReasonNow == "" {
		killReasonNow = "ole"
	}
	errText := decodeBuffer(readFileCapped(errFile, 256*1024))
	rawMeasuredMs := elapsedMs
	if killAt > 0 && killAt < elapsedMs {
		rawMeasuredMs = killAt
	}
	netMeasuredMs := rawMeasuredMs
	if startupOverheadMs > 0 {
		netMeasuredMs = math.Max(0, rawMeasuredMs-startupOverheadMs)
	}
	base := map[string]any{
		"idx":      opts.Index,
		"timeMs":   int(math.Max(1, math.Round(netMeasuredMs))),
		"memoryKB": maxMem,
	}

	if killReasonNow == "mle" {
		base["status"] = "mle"
		base["msg"] = fmt.Sprintf("内存超限（限制 %d MB）", memLimitMb)
		return base
	}
	if killReasonNow == "ole" {
		base["status"] = "ole"
		base["msg"] = fmt.Sprintf("输出超过 %d MB，已被强制终止", int(math.Round(float64(MaxOutputBytes)/1024/1024)))
		return base
	}
	if killReasonNow == "tle" || netMeasuredMs > float64(limitMs)+startupAllowance {
		base["status"] = "tle"
		base["msg"] = fmt.Sprintf("运行超时（限制 %d ms）", limitMs)
		return base
	}

	if !wr.signaled && wr.code != 0 {
		if oomRe.MatchString(errText) {
			base["status"] = "mle"
			msg := "内存超限（运行期间内存分配失败）"
			if errText != "" {
				msg += "：" + sliceRunes(collapseSpaces(errText), 300)
			}
			base["msg"] = msg
			return base
		}
		base["status"] = "re"
		msg := fmt.Sprintf("运行错误（退出码 %d）", wr.code)
		if errText != "" {
			msg += "：" + sliceRunes(collapseSpaces(errText), 500)
		}
		base["msg"] = msg
		return base
	}
	if wr.signaled {
		if oomRe.MatchString(errText) {
			base["status"] = "mle"
			base["msg"] = "内存超限"
			return base
		}
		base["status"] = "re"
		msg := "进程被信号终止"
		if errText != "" {
			msg += "：" + sliceRunes(errText, 300)
		}
		base["msg"] = msg
		return base
	}

	if opts.Custom || opts.Raw {
		limit := 64 * 1024
		if opts.Raw {
			limit = 4 * 1024 * 1024
		}
		base["status"] = "ok"
		base["msg"] = ""
		base["outputText"] = sliceRunes(actual, limit)
		base["stderrText"] = sliceRunes(errText, 4*1024)
		return base
	}

	expected := ""
	if opts.Test != nil {
		expected = asString(opts.Test, "output")
	}
	status, diff := compareOutput(actual, expected, asBool(problem, "strictOutput"))
	msg := ""
	if status == "pe" {
		msg = "格式错误（内容一致但换行/空白不同）"
	} else if status == "wa" {
		msg = "答案错误"
	}
	actualText := ""
	if status != "ac" {
		actualText = sliceRunes(actual, 16*1024)
	}
	base["status"] = status
	base["msg"] = msg
	base["diff"] = diff
	base["actualText"] = actualText
	base["stderrText"] = sliceRunes(errText, 2*1024)
	return base
}

func jvmExecArgs(memLimitMb, stackLimitKB int) []string {
	xss := "64m"
	if stackLimitKB > 0 {
		xss = fmt.Sprintf("%dk", int(math.Round(float64(stackLimitKB))))
	}
	return []string{"-Xmx" + fmt.Sprint(memLimitMb) + "m", "-Xss" + xss, "-XX:+UseSerialGC", "-Dfile.encoding=UTF-8"}
}

func collapseSpaces(s string) string {
	return strings.Join(strings.Fields(s), " ")
}

type waitResult struct {
	at       time.Time
	code     int
	signaled bool
}
