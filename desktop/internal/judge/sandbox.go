// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package judge

import (
	"fmt"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"

	"ojqacm/desktop/internal/langs"
)

const (
	isolateCompileTimeMs = 30000
	pyEnvName            = "PYTHONIOENCODING"
)

func pySandboxEnv() map[string]string {
	return map[string]string{"PYTHONIOENCODING": "utf-8", "PYTHONUTF8": "1", "PYTHONDONTWRITEBYTECODE": "1"}
}

func isolateCapable(lang string) bool {
	return isCxxLangKey(lang) || lang == "python" || lang == "java" || lang == "go"
}

// isoCompiler 返回 C/C++ 系语言在 isolate 中使用的编译器路径。
func (j *Judge) isoCompiler(lang string) string {
	if isWindows {
		j.wslMu.Lock()
		defer j.wslMu.Unlock()
		switch lang {
		case "c":
			return j.wsl.Tools["gcc"]
		case "cpp":
			return j.wsl.Tools["g++"]
		case "c_clang":
			return j.wsl.Tools["clang"]
		default:
			return j.wsl.Tools["clang++"]
		}
	}
	return asString(asMap(getCompilers(j.Env())[lang]), "path")
}

// isoCompilers 返回当前 isolate 后端使用的编译器路径（原生 Linux 用本机 ENV，Windows WSL 用 WSL 内工具）。
func (j *Judge) isoCompilers() (c, cpp, python, java, javac, goPath string) {
	if isWindows {
		j.wslMu.Lock()
		tools := map[string]string{}
		for k, v := range j.wsl.Tools {
			tools[k] = v
		}
		j.wslMu.Unlock()
		return tools["gcc"], tools["g++"], tools["python3"], tools["java"], tools["javac"], tools["go"]
	}
	comp := getCompilers(j.Env())
	return asString(asMap(comp["c"]), "path"),
		asString(asMap(comp["cpp"]), "path"),
		asString(asMap(comp["python"]), "path"),
		asString(asMap(comp["java"]), "javaPath"),
		asString(asMap(comp["java"]), "javacPath"),
		asString(asMap(comp["go"]), "path")
}

// isolateLangProblem 判断某语言能否在 isolate 中执行（编译器/解释器必须位于沙箱可见路径内）。
func (j *Judge) isolateLangProblem(langKey string) string {
	_, _, python, _, javac, goPath := j.isoCompilers()
	tool := ""
	name := langKey
	if meta, ok := langs.ByID[langKey]; ok {
		name = meta.Name
	}
	if isCxxLangKey(langKey) {
		tool = j.isoCompiler(langKey)
	}
	switch langKey {
	case "python":
		tool = python
	case "java":
		tool = javac
	case "go":
		tool = goPath
	}
	if tool == "" {
		return "未检测到 " + name + " 编译器"
	}
	if !boxVisible(tool) {
		return "编译器不在沙箱可见路径内（" + tool + "）"
	}
	return ""
}

// compileInIsolate 在编译 box 内编译提交，产物留在 /box 中。
func (j *Judge) compileInIsolate(session boxSession, langKey, std, code string, o2 bool, stackLimitKB int) compileOutcome {
	_, _, pythonPath, _, javacPath, goPath := j.isoCompilers()
	meta, ok := langs.ByID[langKey]
	if !ok {
		return compileOutcome{Error: "不支持的语言: " + langKey}
	}
	limits := func(timeMs, wallMs, cgMemKB, processes int) boxExecOpts {
		return boxExecOpts{stderr: "/box/ce.err", timeMs: timeMs, wallMs: wallMs, cgMemKB: cgMemKB, processes: processes}
	}
	readErr := func(r boxExecResult) string {
		errOut := decodeBuffer(session.readFile("compile", "ce.err", 8000))
		if errOut == "" {
			errOut = r.Msg
		}
		if errOut == "" {
			errOut = "编译失败"
		}
		return sliceRunes(errOut, 8000)
	}

	switch langKey {
	case "c", "cpp", "c_clang", "cpp_clang":
		if err := clangHeaderError(langKey, code); err != "" {
			return compileOutcome{Error: err}
		}
		ext := meta.Ext
		if err := session.writeFile("compile", "Main."+ext, []byte(code)); err != nil {
			return compileOutcome{Error: "编译沙箱错误：" + err.Error()}
		}
		cc := j.isoCompiler(langKey)
		if cc == "" {
			return compileOutcome{Error: "未检测到 " + meta.Name + " 编译器"}
		}
		argv := []string{cc, "-std=" + std}
		if isClangKey(langKey) {
			argv = append(argv, "-pedantic-errors")
		}
		if o2 {
			argv = append(argv, "-O2")
		}
		argv = append(argv, "-pipe", "-finput-charset=UTF-8", "/box/Main."+ext, "-o", "/box/main")
		if isCLangKey(langKey) {
			argv = append(argv, "-lm")
		}
		opt := limits(isolateCompileTimeMs, isolateCompileTimeMs+15000, 2*1024*1024, 256)
		opt.argv = argv
		opt.memKB = 3 * 1024 * 1024
		r := session.execCompile(opt)
		if r.Status == "ok" {
			if err := session.copyCompileToRun([]string{"main"}); err != nil {
				return compileOutcome{Error: "复制编译产物失败：" + err.Error()}
			}
			return compileOutcome{Ok: true, Ctx: &compileCtx{Exe: "/box/main", Src: "/box/Main." + ext}}
		}
		if r.Status == "tle" {
			return compileOutcome{Error: fmt.Sprintf("编译超时（超过 %d 秒）", isolateCompileTimeMs/1000)}
		}
		if r.Status == "se" {
			return compileOutcome{Error: "编译沙箱错误：" + r.Msg}
		}
		return compileOutcome{Error: readErr(r)}

	case "python":
		if err := session.writeFile("compile", "Main.py", []byte(code)); err != nil {
			return compileOutcome{Error: "编译沙箱错误：" + err.Error()}
		}
		opt := boxExecOpts{
			argv:      []string{pythonPath, "-X", "utf8", "-c", "import py_compile; py_compile.compile(\"/box/Main.py\", doraise=True)"},
			env:       pySandboxEnv(),
			stderr:    "/box/ce.err",
			timeMs:    20000,
			wallMs:    30000,
			cgMemKB:   512 * 1024,
			processes: 64,
		}
		r := session.execCompile(opt)
		if r.Status == "ok" {
			if err := session.copyCompileToRun([]string{"Main.py"}); err != nil {
				return compileOutcome{Error: "复制编译产物失败：" + err.Error()}
			}
			return compileOutcome{Ok: true, Ctx: &compileCtx{Src: "/box/Main.py"}}
		}
		if r.Status == "tle" {
			return compileOutcome{Error: "语法检查超时"}
		}
		return compileOutcome{Error: readErr(r)}

	case "go":
		if err := session.writeFile("compile", "Main.go", []byte(code)); err != nil {
			return compileOutcome{Error: "编译沙箱错误：" + err.Error()}
		}
		opt := limits(isolateCompileTimeMs, isolateCompileTimeMs+15000, 2*1024*1024, 256)
		opt.argv = []string{goPath, "build", "-o", "/box/main", "/box/Main.go"}
		opt.memKB = 3 * 1024 * 1024
		opt.env = map[string]string{"GOCACHE": "/tmp/gocache", "GOPATH": "/tmp/gopath", "HOME": "/tmp", "GO111MODULE": "off", "GOTOOLCHAIN": "local", "CGO_ENABLED": "0"}
		r := session.execCompile(opt)
		if r.Status == "ok" {
			if err := session.copyCompileToRun([]string{"main"}); err != nil {
				return compileOutcome{Error: "复制编译产物失败：" + err.Error()}
			}
			return compileOutcome{Ok: true, Ctx: &compileCtx{Exe: "/box/main", Src: "/box/Main.go"}}
		}
		errOut := decodeBuffer(session.readFile("compile", "ce.err", 8000))
		if strings.Contains(errOut, "failed to trim cache") && len(session.listCompileFiles(regexp.MustCompile("^main$"))) > 0 {
			if err := session.copyCompileToRun([]string{"main"}); err != nil {
				return compileOutcome{Error: "复制编译产物失败：" + err.Error()}
			}
			return compileOutcome{Ok: true, Ctx: &compileCtx{Exe: "/box/main", Src: "/box/Main.go"}}
		}
		if r.Status == "tle" {
			return compileOutcome{Error: fmt.Sprintf("编译超时（超过 %d 秒）", isolateCompileTimeMs/1000)}
		}
		if r.Status == "se" {
			return compileOutcome{Error: "编译沙箱错误：" + r.Msg}
		}
		return compileOutcome{Error: readErr(r)}

	case "java":
		if err := session.writeFile("compile", "Main.java", []byte(code)); err != nil {
			return compileOutcome{Error: "编译沙箱错误：" + err.Error()}
		}
		opt := boxExecOpts{
			argv:      []string{javacPath, "--release", std, "-encoding", "UTF-8", "-d", "/box", "/box/Main.java"},
			stderr:    "/box/ce.err",
			timeMs:    isolateCompileTimeMs,
			wallMs:    isolateCompileTimeMs + 15000,
			cgMemKB:   2 * 1024 * 1024,
			processes: 256,
		}
		r := session.execCompile(opt)
		if r.Status == "ok" {
			classes := session.listCompileFiles(regexp.MustCompile("\\.class$"))
			if len(classes) == 0 {
				return compileOutcome{Error: "编译未产生 class 文件"}
			}
			if err := session.copyCompileToRun(classes); err != nil {
				return compileOutcome{Error: "复制编译产物失败：" + err.Error()}
			}
			return compileOutcome{Ok: true, Ctx: &compileCtx{Src: "/box/Main.java"}}
		}
		if r.Status == "tle" {
			return compileOutcome{Error: fmt.Sprintf("编译超时（超过 %d 秒）", isolateCompileTimeMs/1000)}
		}
		errOut := decodeBuffer(session.readFile("compile", "ce.err", 8000))
		if m := publicClassRe.FindStringSubmatch(code); len(m) == 2 && m[1] != "Main" {
			errOut += "\n\n提示：Java 提交必须使用 public class Main。"
		}
		if errOut == "" {
			errOut = r.Msg
		}
		if errOut == "" {
			errOut = "编译失败"
		}
		return compileOutcome{Error: sliceRunes(errOut, 8000)}
	}
	return compileOutcome{Error: "不支持的语言: " + langKey}
}

type sandboxTestOpts struct {
	Problem map[string]any
	Lang    string
	Std     string
	Session boxSession
	Test    map[string]any
	Index   int
	Custom  bool
	Raw     bool
}

type cgAware interface{ usingCgroup() bool }

func usingCgroup(s boxSession) bool {
	if c, ok := s.(cgAware); ok {
		return c.usingCgroup()
	}
	return false
}

func (s *nativeSession) usingCgroup() bool { return s.cgMode }
func (s *wslSession) usingCgroup() bool    { return s.cgMode }

// runOneTestSandbox 沙箱内跑一个测试点：输入输出都在 box 目录内。
func (j *Judge) runOneTestSandbox(opts sandboxTestOpts) map[string]any {
	problem := opts.Problem
	langKey := opts.Lang
	lang := langs.ByID[langKey]
	tlBase := math.Max(100, numOrZeroFalsy(problem["timeLimit"], 1000))
	limitMs := int(math.Max(100, math.Round(tlBase*float64(lang.TimeMult))))
	memLimitMb := int(math.Max(16, numOrZeroFalsy(problem["memoryLimit"], 256)))
	stackLimitKB := int(math.Max(0, numOrZeroFalsy(problem["stackLimitKB"], 0)))

	_, _, pythonPath, javaPath, _, _ := j.isoCompilers()
	var argv []string
	env := map[string]string{}
	var cgMemKB, memKB, processes int
	switch {
	case isCxxLangKey(langKey) || langKey == "go":
		argv = []string{"/box/main"}
		cgMemKB = memLimitMb * 1024
		extra := 64
		if langKey == "go" {
			extra = 128
		}
		memKB = (memLimitMb + extra) * 1024
		processes = 32
	case langKey == "python":
		argv = []string{pythonPath, "-X", "utf8", "-u", "/box/Main.py"}
		env = pySandboxEnv()
		cgMemKB = (memLimitMb + 16) * 1024
		memKB = (memLimitMb + 256) * 1024
		processes = 64
	default:
		xss := "64m"
		if stackLimitKB > 0 {
			xss = fmt.Sprintf("%dk", int(math.Round(float64(stackLimitKB))))
		}
		argv = []string{javaPath, fmt.Sprintf("-Xmx%dm", memLimitMb), "-Xss" + xss,
			"-XX:+UseSerialGC", "-Dfile.encoding=UTF-8", "-cp", "/box", "Main"}
		cgMemKB = (memLimitMb + 512) * 1024
		processes = 256
	}
	session := opts.Session
	input := ""
	if opts.Test != nil {
		input = asString(opts.Test, "input")
	}
	_ = session.writeFile("run", "in.txt", []byte(input))
	_ = session.writeFile("run", "out.txt", []byte(""))
	opt := boxExecOpts{
		argv:      argv,
		env:       env,
		stdin:     "/box/in.txt",
		stdout:    "/box/out.txt",
		stderr:    "/box/err.txt",
		timeMs:    limitMs,
		wallMs:    limitMs + 1000,
		cgMemKB:   cgMemKB,
		memKB:     memKB,
		stackKB:   stackLimitKB,
		processes: processes,
	}
	if usingCgroup(session) {
		opt.memKB = 0
	}
	r := session.execRun(opt)

	outSize := session.outSize("run", "out.txt")
	outBuf := session.readFile("run", "out.txt", MaxOutputBytes)
	actual := decodeBuffer(outBuf)
	errText := decodeBuffer(session.readFile("run", "err.txt", 256*1024))
	base := map[string]any{"idx": opts.Index, "timeMs": r.TimeMs, "memoryKB": r.MemoryKB}

	if outSize > MaxOutputBytes {
		base["status"] = "ole"
		base["msg"] = fmt.Sprintf("输出超过 %d MB，已被强制终止", int(math.Round(float64(MaxOutputBytes)/1024/1024)))
		return base
	}
	if r.Status == "tle" {
		base["status"] = "tle"
		base["msg"] = fmt.Sprintf("运行超时（限制 %d ms）", limitMs)
		return base
	}
	if r.Status == "mle" {
		base["status"] = "mle"
		base["msg"] = fmt.Sprintf("内存超限（限制 %d MB）", memLimitMb)
		return base
	}
	if r.Status == "se" {
		base["status"] = "se"
		base["msg"] = r.Msg
		return base
	}
	if r.Status == "re" {
		msg := r.Msg
		if errText != "" {
			msg += "：" + sliceRunes(collapseSpaces(errText), 400)
		}
		base["status"] = "re"
		base["msg"] = msg
		return base
	}
	extra := 0
	if langKey == "python" {
		extra = 16
	}
	if memLimitMb > 0 && langKey != "java" && r.MemoryKB > (memLimitMb+extra)*1024 {
		base["status"] = "mle"
		base["msg"] = fmt.Sprintf("内存超限（限制 %d MB）", memLimitMb)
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

func (j *Judge) openSandboxSession() (boxSession, error) {
	switch runtime.GOOS {
	case "linux":
		s, err := j.openNativeSession()
		if err != nil {
			return nil, err
		}
		return s, nil
	case "windows":
		s, err := j.openWSLSession()
		if err != nil {
			return nil, err
		}
		return s, nil
	}
	return nil, fmt.Errorf("当前平台不支持 isolate 沙箱")
}

func (j *Judge) releaseSession(s boxSession) {
	if s == nil {
		return
	}
	s.close()
	switch v := s.(type) {
	case *nativeSession:
		v.release()
	case *wslSession:
		v.release()
	}
}

// applySpecialToCases 把原始输出按特殊评判转成最终状态；cases[i].outputText 为选手原始输出。
func (j *Judge) applySpecialToCases(problem map[string]any, tests []map[string]any, cases []map[string]any, dir string) {
	spec := asMap(problem["specialJudge"])
	if spec == nil {
		spec = map[string]any{}
	}
	if asString(spec, "mode") != "code" {
		epsVal, present := spec["eps"]
		for i, c := range cases {
			if asString(c, "status") != "ok" {
				continue
			}
			out := asString(c, "outputText")
			expected := ""
			if i < len(tests) && tests[i] != nil {
				expected = asString(tests[i], "output")
			}
			status, msg := floatCompare(out, expected, epsVal, present)
			c["status"] = status
			c["msg"] = msg
			if status != "ac" {
				c["actualText"] = sliceRunes(out, 16*1024)
			}
			delete(c, "outputText")
		}
		return
	}
	triples := make([]map[string]any, len(tests))
	for i, t := range tests {
		input := ""
		answer := ""
		if t != nil {
			input = asString(t, "input")
			answer = asString(t, "output")
		}
		out := ""
		if i < len(cases) && cases[i] != nil {
			out = asString(cases[i], "outputText")
		}
		triples[i] = map[string]any{"input": input, "answer": answer, "output": out}
	}
	r := j.runCustomLocal(spec, triples, filepath.Join(dir, "checker"))
	if !asBool(r, "ok") {
		for _, c := range cases {
			if asString(c, "status") == "ok" {
				c["status"] = "se"
				c["msg"] = "校验器错误：" + asString(r, "error")
				delete(c, "outputText")
			}
		}
		return
	}
	results := asMapSlice(r["cases"])
	for i, c := range cases {
		if asString(c, "status") != "ok" {
			continue
		}
		var sc map[string]any
		for _, m := range results {
			if m != nil && asInt(m["idx"], 0) == i+1 {
				sc = m
				break
			}
		}
		if sc == nil {
			sc = map[string]any{"status": "se", "msg": "校验器未返回结果"}
		}
		status := asString(sc, "status")
		c["status"] = status
		c["msg"] = asString(sc, "msg")
		if status != "ac" {
			c["actualText"] = sliceRunes(asString(c, "outputText"), 16*1024)
		}
		delete(c, "outputText")
	}
}

// applyNormalToCases 普通比对（宽松/严格），把结果写回 case。
func applyNormalToCases(problem map[string]any, tests []map[string]any, cases []map[string]any) {
	for i, c := range cases {
		if asString(c, "status") != "ok" {
			continue
		}
		out := asString(c, "outputText")
		expected := ""
		if i < len(tests) && tests[i] != nil {
			expected = asString(tests[i], "output")
		}
		status, diff := compareOutput(out, expected, asBool(problem, "strictOutput"))
		c["status"] = status
		if status == "pe" {
			c["msg"] = "格式错误（内容一致但换行/空白不同）"
		} else if status == "wa" {
			c["msg"] = "答案错误"
		} else {
			c["msg"] = ""
		}
		if diff != nil {
			c["diff"] = diff
		}
		if status != "ac" {
			c["actualText"] = sliceRunes(out, 16*1024)
		}
		delete(c, "outputText")
	}
}

var _ = os.Getenv
