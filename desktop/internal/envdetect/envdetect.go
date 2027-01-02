// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

// Package envdetect 移植 lib/env.js：探测本机编译器与语言标准。
package envdetect

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"time"

	"ojqacm/desktop/internal/langs"
	"ojqacm/desktop/internal/store"
)

var isWin = runtime.GOOS == "windows"

var winExtRe = regexp.MustCompile("(?i)\\.(exe|cmd|bat)$")
var shortVerRe = regexp.MustCompile("[0-9]+(\\.[0-9]+){0,3}")
var goVerRe = regexp.MustCompile("go([0-9]+\\.[0-9]+(\\.[0-9]+)?)")
var sdk10Re = regexp.MustCompile("^10\\.")

// Detector 带缓存的编译器环境探测。
type Detector struct {
	st     *store.Store
	mu     sync.Mutex
	cached map[string]any
}

func New(st *store.Store) *Detector { return &Detector{st: st} }

// Detect 探测环境；force=true 时忽略缓存。返回结构与 /api/env 一致。
func (d *Detector) Detect(force bool) map[string]any {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.cached != nil && !force {
		return d.cached
	}
	cfgPaths := map[string]string{}
	d.st.View(func(st *store.State) {
		if p, ok := st.Config["paths"].(map[string]any); ok {
			for k, v := range p {
				if s, ok := v.(string); ok && s != "" {
					cfgPaths[k] = s
				}
			}
		}
	})
	res := detect(cfgPaths)
	d.cached = res
	return res
}

type runner struct {
	win  bool
	mu   sync.Mutex
	memo map[string]string
}

func newRunner() *runner {
	return &runner{win: isWin, memo: map[string]string{}}
}

func (r *runner) run(exe string, args []string, stdin string, timeout time.Duration) (string, error) {
	if exe == "" {
		return "", fmt.Errorf("no executable")
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, exe, args...)
	hideWindow(cmd)
	if stdin != "" {
		cmd.Stdin = strings.NewReader(stdin)
	}
	out, err := cmd.CombinedOutput()
	return strings.TrimSpace(string(out)), err
}

func splitLines(s string) []string {
	s = strings.ReplaceAll(s, "\r\n", "\n")
	s = strings.ReplaceAll(s, "\r", "\n")
	return strings.Split(s, "\n")
}

func isFile(p string) bool {
	if p == "" {
		return false
	}
	st, err := os.Stat(p)
	return err == nil && !st.IsDir()
}

func firstExisting(list ...string) string {
	for _, p := range list {
		if isFile(p) {
			return p
		}
	}
	return ""
}

// firstWithWhich 先检查显式配置与常见路径，全部未命中时才调用 which，
// 避免 firstExisting(..., r.which(...)) 参数急求值导致每次探测都先启动 where/which 进程。
func (r *runner) firstWithWhich(cfg string, fixed []string, tools ...string) string {
	if p := firstExisting(append([]string{cfg}, fixed...)...); p != "" {
		return p
	}
	for _, t := range tools {
		if p := r.which(t); p != "" {
			return p
		}
	}
	return ""
}

// allToolNames 收集探测会用到的全部工具名（供并发预解析 which 缓存）。
func allToolNames() []string {
	set := map[string]bool{}
	add := func(names ...string) {
		for _, n := range names {
			if n != "" {
				set[n] = true
			}
		}
	}
	add("gcc", "g++", "python", "python3", "javac", "java", "gdb", "go", "dotnet")
	for _, id := range langs.Order {
		if meta, ok := langs.ByID[id]; ok {
			add(meta.Tools...)
		}
	}
	add("java", "node", "mono", "ld", "scala")
	out := make([]string, 0, len(set))
	for n := range set {
		out = append(out, n)
	}
	return out
}

// prewarmWhich 并发预解析 where/which 缓存（每个工具只查一次，限制同时启动的进程数）。
func prewarmWhich(r *runner) {
	names := allToolNames()
	sem := make(chan struct{}, 8)
	var wg sync.WaitGroup
	for _, n := range names {
		wg.Add(1)
		go func(n string) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			r.which(n)
		}(n)
	}
	wg.Wait()
}

// winPathExts 返回 Windows 可执行扩展名顺序（只保留探测规则接受的 .exe/.cmd/.bat）。
func winPathExts() []string {
	raw := os.Getenv("PATHEXT")
	exts := []string{}
	seen := map[string]bool{}
	for _, part := range strings.Split(raw, ";") {
		e := strings.ToLower(strings.TrimSpace(part))
		if e == ".exe" || e == ".cmd" || e == ".bat" {
			if !seen[e] {
				seen[e] = true
				exts = append(exts, e)
			}
		}
	}
	if len(exts) == 0 {
		return []string{".exe", ".cmd", ".bat"}
	}
	return exts
}

// whichWindows 纯 Go 实现 Windows 的 where 查找：先当前目录再 PATH，按 PATHEXT 顺序匹配，
// 跳过 WindowsApps（Store 占位别名）。避免每次探测为大量工具启动 where 子进程。
func whichWindows(cmd string) string {
	hasExt := winExtRe.MatchString(cmd)
	dirs := make([]string, 0, 16)
	if wd, err := os.Getwd(); err == nil && wd != "" {
		dirs = append(dirs, wd)
	}
	for _, d := range filepath.SplitList(os.Getenv("PATH")) {
		d = strings.TrimSpace(strings.Trim(d, "\""))
		if d != "" {
			dirs = append(dirs, d)
		}
	}
	accept := func(p string) bool {
		return isFile(p) && !strings.Contains(strings.ToLower(p), "windowsapps")
	}
	exts := winPathExts()
	for _, dir := range dirs {
		if hasExt {
			if cand := filepath.Join(dir, cmd); accept(cand) {
				return cand
			}
			continue
		}
		for _, e := range exts {
			if cand := filepath.Join(dir, cmd+e); accept(cand) {
				return cand
			}
		}
	}
	return ""
}

func (r *runner) which(cmd string) string {
	r.mu.Lock()
	v, ok := r.memo[cmd]
	r.mu.Unlock()
	if ok {
		return v
	}
	res := ""
	if r.win {
		res = whichWindows(cmd)
	} else {
		out, err := r.run("which", []string{cmd}, "", 5*time.Second)
		if err == nil {
			for _, line := range splitLines(out) {
				line = strings.TrimSpace(line)
				if line != "" {
					res = line
					break
				}
			}
		}
	}
	r.mu.Lock()
	if prev, ok := r.memo[cmd]; ok {
		r.mu.Unlock()
		return prev
	}
	r.memo[cmd] = res
	r.mu.Unlock()
	return res
}

func (r *runner) versionOf(exe string, args []string) string {
	if exe == "" {
		return ""
	}
	out, _ := r.run(exe, args, "", 8*time.Second)
	lines := splitLines(out)
	if len(lines) > 0 {
		return strings.TrimSpace(lines[0])
	}
	return ""
}

func shortVersion(text, fallback string) string {
	if m := shortVerRe.FindString(text); m != "" {
		return m
	}
	return fallback
}

func findJdkInTools() string {
	candidates := []string{}
	if env := strings.TrimSpace(os.Getenv("OJQ_TOOLS_DIR")); env != "" {
		candidates = append(candidates, env)
	}
	if exe, err := os.Executable(); err == nil {
		dir := filepath.Dir(exe)
		candidates = append(candidates, filepath.Join(dir, "tools"), filepath.Join(dir, "..", "..", "..", "tools"))
	}
	if cwd, err := os.Getwd(); err == nil {
		candidates = append(candidates, filepath.Join(cwd, "tools"), filepath.Join(cwd, "..", "tools"))
	}
	for _, tools := range candidates {
		entries, err := os.ReadDir(tools)
		if err != nil {
			continue
		}
		for _, e := range entries {
			if !e.IsDir() {
				continue
			}
			base := filepath.Join(tools, e.Name())
			javac := filepath.Join(base, "bin", "javac")
			if isWin {
				javac = filepath.Join(base, "bin", "javac.exe")
			}
			if isFile(javac) {
				return filepath.Join(base, "bin")
			}
		}
	}
	return ""
}

func testCStandard(r *runner, gcc, flag string) bool {
	if gcc == "" {
		return false
	}
	_, err := r.run(gcc, []string{"-std=" + flag, "-fsyntax-only", "-x", "c", "-"}, "int main(void){return 0;}\n", 8*time.Second)
	return err == nil
}

func testCppStandard(r *runner, gpp, flag string) bool {
	if gpp == "" {
		return false
	}
	_, err := r.run(gpp, []string{"-std=" + flag, "-fsyntax-only", "-x", "c++", "-"}, "int main(){return 0;}\n", 8*time.Second)
	return err == nil
}

func testJavaRelease(r *runner, javac string, release int) bool {
	if javac == "" {
		return false
	}
	dir, err := os.MkdirTemp("", "ojq-java-")
	if err != nil {
		return false
	}
	defer os.RemoveAll(dir)
	src := filepath.Join(dir, "Main.java")
	if err := os.WriteFile(src, []byte("public class Main { public static void main(String[] a) {} }"), 0o644); err != nil {
		return false
	}
	_, err = r.run(javac, []string{"--release", fmt.Sprintf("%d", release), "-encoding", "UTF-8", "-d", dir, src}, "", 30*time.Second)
	return err == nil
}

func platformName() string {
	switch runtime.GOOS {
	case "windows":
		return "win32"
	case "darwin":
		return "darwin"
	default:
		return runtime.GOOS
	}
}

func archName() string {
	switch runtime.GOARCH {
	case "amd64":
		return "x64"
	case "386":
		return "ia32"
	case "arm64":
		return "arm64"
	default:
		return runtime.GOARCH
	}
}

func detect(cfgPaths map[string]string) map[string]any {
	r := newRunner()
	compilers := map[string]any{}
	// 工具缓存预解析放到后台，不阻塞核心编译器与标准探测的关键路径。
	go prewarmWhich(r)

	gcc := r.firstWithWhich(cfgPaths["gcc"], []string{
		winPath(isWin, "D:\\mingw64\\bin\\gcc.exe"),
		winPath(isWin, "C:\\mingw64\\bin\\gcc.exe"),
		unixPath(isWin, "/usr/bin/gcc"),
		unixPath(isWin, "/usr/local/bin/gcc"),
	}, "gcc")
	gpp := r.firstWithWhich(cfgPaths["gpp"], []string{
		winPath(isWin, "D:\\mingw64\\bin\\g++.exe"),
		winPath(isWin, "C:\\mingw64\\bin\\g++.exe"),
		unixPath(isWin, "/usr/bin/g++"),
		unixPath(isWin, "/usr/local/bin/g++"),
	}, "g++")
	clang := r.firstWithWhich(cfgPaths["clang"], []string{
		winPath(isWin, "D:\\Program Files\\LLVM\\bin\\clang.exe"),
		winPath(isWin, "C:\\Program Files\\LLVM\\bin\\clang.exe"),
		winPath(isWin, "D:\\mingw64\\bin\\clang.exe"),
		unixPath(isWin, "/usr/bin/clang"),
		unixPath(isWin, "/usr/local/bin/clang"),
	}, "clang")
	clangpp := r.firstWithWhich(cfgPaths["clangpp"], []string{
		winPath(isWin, "D:\\Program Files\\LLVM\\bin\\clang++.exe"),
		winPath(isWin, "C:\\Program Files\\LLVM\\bin\\clang++.exe"),
		winPath(isWin, "D:\\mingw64\\bin\\clang++.exe"),
		unixPath(isWin, "/usr/bin/clang++"),
		unixPath(isWin, "/usr/local/bin/clang++"),
	}, "clang++")
	python := r.firstWithWhich(cfgPaths["python"], []string{
		winPath(isWin, "D:\\Program Files\\Python315\\python.exe"),
		winPath(isWin, "D:\\Program Files\\Python315\\python3.exe"),
		unixPath(isWin, "/usr/bin/python3"),
		unixPath(isWin, "/usr/local/bin/python3"),
	}, "python", "python3")
	jdkBin := findJdkInTools()
	javac := r.firstWithWhich(cfgPaths["javac"], []string{
		winOrUnix(isWin, jdkBin, "javac.exe", jdkBin, "javac"),
		winPath(isWin, "C:\\Program Files\\Common Files\\Oracle\\Java\\javapath\\javac.exe"),
		unixPath(isWin, "/usr/bin/javac"),
		winPath(isWin, "C:\\Program Files\\Java\\latest\\bin\\javac.exe"),
		unixPath(isWin, "/usr/local/bin/javac"),
	}, "javac")
	javacDir := ""
	if javac != "" {
		javacDir = filepath.Dir(javac)
	}
	java := r.firstWithWhich(cfgPaths["java"], []string{
		companion(javacDir, "java"),
		winPath(isWin, "C:\\Program Files\\Common Files\\Oracle\\Java\\javapath\\java.exe"),
		unixPath(isWin, "/usr/bin/java"),
	}, "java")
	gdb := r.firstWithWhich(cfgPaths["gdb"], []string{
		winPath(isWin, "D:\\mingw64\\bin\\gdb.exe"),
		unixPath(isWin, "/usr/bin/gdb"),
	}, "gdb")
	goExe := r.firstWithWhich(cfgPaths["go"], []string{
		winPath(isWin, "C:\\Program Files\\Go\\bin\\go.exe"),
		unixPath(isWin, "/usr/local/go/bin/go"),
		unixPath(isWin, "/usr/bin/go"),
	}, "go")

	cStdDefs := []struct{ id, label string }{
		{"gnu23", "GNU C23"}, {"gnu17", "GNU C17"}, {"gnu11", "GNU C11"},
	}
	cppStdDefs := []struct{ id, label string }{
		{"gnu++26", "GNU C++26"}, {"gnu++23", "GNU C++23"}, {"gnu++20", "GNU C++20"},
		{"gnu++17", "GNU C++17"}, {"gnu++14", "GNU C++14"}, {"gnu++11", "GNU C++11"},
	}
	clangCStdDefs := []struct{ id, label string }{
		{"c23", "ISO C23"}, {"c17", "ISO C17"}, {"c11", "ISO C11"},
	}
	clangCppStdDefs := []struct{ id, label string }{
		{"c++26", "ISO C++26"}, {"c++23", "ISO C++23"}, {"c++20", "ISO C++20"},
		{"c++17", "ISO C++17"}, {"c++14", "ISO C++14"}, {"c++11", "ISO C++11"},
	}
	javaReleaseDefs := []struct {
		id, label string
		rel       int
	}{
		{"17", "Java 17", 17}, {"21", "Java 21", 21}, {"25", "Java 25", 25}, {"27", "Java 27", 27},
	}

	// 版本与标准探测并发执行（各编译器/标准互不依赖）；order 保持不变。
	cStdOK := make([]bool, len(cStdDefs))
	cppStdOK := make([]bool, len(cppStdDefs))
	clangCStdOK := make([]bool, len(clangCStdDefs))
	clangCppStdOK := make([]bool, len(clangCppStdDefs))
	javaRelOK := make([]bool, len(javaReleaseDefs))
	var (
		probeWG                                                   sync.WaitGroup
		gccVer, gppVer, clangVer, clangppVer, javacVer, gdbVerRaw string
		pyVersionRaw, goVersionRaw                                string
	)
	for i, s := range cStdDefs {
		probeWG.Add(1)
		go func(i int, id string) {
			defer probeWG.Done()
			cStdOK[i] = testCStandard(r, gcc, id)
		}(i, s.id)
	}
	for i, s := range cppStdDefs {
		probeWG.Add(1)
		go func(i int, id string) {
			defer probeWG.Done()
			cppStdOK[i] = testCppStandard(r, gpp, id)
		}(i, s.id)
	}
	for i, s := range clangCStdDefs {
		probeWG.Add(1)
		go func(i int, id string) {
			defer probeWG.Done()
			clangCStdOK[i] = testCStandard(r, clang, id)
		}(i, s.id)
	}
	for i, s := range clangCppStdDefs {
		probeWG.Add(1)
		go func(i int, id string) {
			defer probeWG.Done()
			clangCppStdOK[i] = testCppStandard(r, clangpp, id)
		}(i, s.id)
	}
	for i, s := range javaReleaseDefs {
		probeWG.Add(1)
		go func(i int, rel int) {
			defer probeWG.Done()
			javaRelOK[i] = testJavaRelease(r, javac, rel)
		}(i, s.rel)
	}
	probeWG.Add(8)
	go func() { defer probeWG.Done(); gccVer = r.versionOf(gcc, []string{"--version"}) }()
	go func() { defer probeWG.Done(); gppVer = r.versionOf(gpp, []string{"--version"}) }()
	go func() { defer probeWG.Done(); clangVer = r.versionOf(clang, []string{"--version"}) }()
	go func() { defer probeWG.Done(); clangppVer = r.versionOf(clangpp, []string{"--version"}) }()
	go func() { defer probeWG.Done(); javacVer = r.versionOf(javac, []string{"-version"}) }()
	go func() { defer probeWG.Done(); gdbVerRaw = r.versionOf(gdb, []string{"--version"}) }()
	go func() { defer probeWG.Done(); pyVersionRaw = r.versionOf(python, []string{"--version"}) }()
	go func() { defer probeWG.Done(); goVersionRaw = r.versionOf(goExe, []string{"version"}) }()

	// 其他语言探测与核心标准探测并行启动（只依赖路径解析，不依赖标准测试结果）。
	type langProbe struct {
		hit, toolName, extraPath string
		extraOk                  bool
		rawVersion               string
		dotnet, sdksOut          string
	}
	probes := map[string]*langProbe{}
	var langWG sync.WaitGroup
	for _, id := range langs.Order {
		if id == "c" || id == "cpp" || id == "c_clang" || id == "cpp_clang" || id == "python" || id == "java" || id == "go" {
			continue
		}
		meta := langs.ByID[id]
		p := &langProbe{extraOk: true}
		probes[id] = p
		if id == "csharp" {
			p.dotnet = cfgPaths["dotnet"]
			if !isFile(p.dotnet) {
				p.dotnet = r.which("dotnet")
			}
			langWG.Add(1)
			go func(p *langProbe, dotnet string) {
				defer langWG.Done()
				p.sdksOut, _ = r.run(dotnet, []string{"--list-sdks"}, "", 8*time.Second)
			}(p, p.dotnet)
			continue
		}
		for _, tool := range meta.Tools {
			candidate := cfgPaths[meta.PathKey]
			if !isFile(candidate) {
				candidate = r.which(tool)
			}
			if candidate != "" {
				p.hit = candidate
				p.toolName = tool
				break
			}
		}
		switch id {
		case "kotlin", "scala", "typescript", "mono", "asm":
			extraName := ""
			switch id {
			case "kotlin":
				extraName = "java"
			case "scala":
				extraName = "scala"
			case "typescript":
				extraName = "node"
			case "mono":
				extraName = "mono"
			case "asm":
				extraName = "ld"
			}
			ep := cfgPaths[extraName]
			if !isFile(ep) {
				ep = r.which(extraName)
			}
			p.extraPath = ep
			p.extraOk = ep != ""
		}
		if p.hit != "" {
			hit := p.hit
			args := meta.VersionArgs
			langWG.Add(1)
			go func(p *langProbe, hit string, args []string) {
				defer langWG.Done()
				p.rawVersion = r.versionOf(hit, args)
			}(p, hit, args)
		}
	}
	probeWG.Wait()

	cStandards := make([]map[string]any, 0, len(cStdDefs))
	for i, s := range cStdDefs {
		cStandards = append(cStandards, map[string]any{"id": s.id, "label": s.label, "ok": cStdOK[i]})
	}
	cppStandards := make([]map[string]any, 0, len(cppStdDefs))
	for i, s := range cppStdDefs {
		cppStandards = append(cppStandards, map[string]any{"id": s.id, "label": s.label, "ok": cppStdOK[i]})
	}
	clangCStandards := make([]map[string]any, 0, len(clangCStdDefs))
	for i, s := range clangCStdDefs {
		clangCStandards = append(clangCStandards, map[string]any{"id": s.id, "label": s.label, "ok": clangCStdOK[i]})
	}
	clangCppStandards := make([]map[string]any, 0, len(clangCppStdDefs))
	for i, s := range clangCppStdDefs {
		clangCppStandards = append(clangCppStandards, map[string]any{"id": s.id, "label": s.label, "ok": clangCppStdOK[i]})
	}
	javaStandards := make([]map[string]any, 0, len(javaReleaseDefs))
	for i, s := range javaReleaseDefs {
		javaStandards = append(javaStandards, map[string]any{"id": s.id, "label": s.label, "ok": javaRelOK[i]})
	}

	pyLabel := shortVersion(pyVersionRaw, "3.15")
	if pyLabel == "" {
		pyLabel = "3.15"
	}
	goLabel := ""
	if m := goVerRe.FindStringSubmatch(goVersionRaw); len(m) >= 2 {
		goLabel = m[1]
	}
	if goLabel == "" {
		goLabel = shortVersion(goVersionRaw, "1.26")
		if goLabel == "" {
			goLabel = "1.26"
		}
	}

	put := func(id string, info map[string]any) {
		meta := langs.ByID[id]
		m := map[string]any{
			"ok":        false,
			"path":      "",
			"version":   "",
			"standards": []map[string]any{},
			"required":  meta.Required,
		}
		for k, v := range info {
			m[k] = v
		}
		compilers[id] = m
	}

	put("c", map[string]any{"ok": gcc != "", "path": gcc, "version": gccVer, "standards": cStandards, "tool": "gcc"})
	put("cpp", map[string]any{"ok": gpp != "", "path": gpp, "version": gppVer, "standards": cppStandards, "tool": "g++"})
	put("c_clang", map[string]any{"ok": clang != "", "path": clang, "version": clangVer, "standards": clangCStandards, "tool": "clang"})
	put("cpp_clang", map[string]any{"ok": clangpp != "", "path": clangpp, "version": clangppVer, "standards": clangCppStandards, "tool": "clang++"})
	put("java", map[string]any{
		"ok": javac != "" && java != "", "path": javac, "javaPath": java, "javacPath": javac,
		"version": javacVer, "standards": javaStandards, "tool": "javac",
	})
	pyV := pyVersionRaw
	if pyV == "" && python != "" {
		pyV = "Python"
	}
	put("python", map[string]any{
		"ok": python != "", "path": python, "version": pyV,
		"standards": []map[string]any{{"id": pyLabel, "label": "Python " + pyLabel, "ok": python != ""}}, "tool": "python",
	})
	goV := goVersionRaw
	if goV == "" && goExe != "" {
		goV = "Go"
	}
	put("go", map[string]any{
		"ok": goExe != "", "path": goExe, "version": goV,
		"standards": []map[string]any{{"id": goLabel, "label": "Go " + goLabel, "ok": goExe != ""}}, "tool": "go",
	})

	langWG.Wait()

	for _, id := range langs.Order {
		if _, exists := compilers[id]; exists {
			continue
		}
		meta := langs.ByID[id]
		p := probes[id]
		if id == "csharp" {
			dotnet := p.dotnet
			sdksOut := p.sdksOut
			has10 := false
			ver := "10.0"
			if sdksOut != "" {
				for _, line := range splitLines(sdksOut) {
					t := strings.TrimSpace(line)
					if sdk10Re.MatchString(t) {
						has10 = true
						ver = t
						break
					}
				}
			}
			version := ver
			if !has10 {
				version = "需要 .NET 10.0 LTS"
			}
			errMsg := ""
			if dotnet == "" {
				errMsg = "未检测到 dotnet"
			} else if !has10 {
				errMsg = "未检测到 10.x SDK"
			}
			put(id, map[string]any{
				"ok": dotnet != "" && has10, "path": dotnet, "version": version,
				"standards": []map[string]any{{"id": "10.0", "label": ".NET 10.0 LTS", "ok": dotnet != "" && has10}},
				"tool":      "dotnet", "error": errMsg,
			})
			continue
		}
		hit := p.hit
		toolName := p.toolName
		extraOk := p.extraOk
		extraPath := p.extraPath
		rawVersion := p.rawVersion
		ver := shortVersion(rawVersion, "")
		version := rawVersion
		if version == "" && hit != "" {
			version = meta.Name
		}
		tool := toolName
		if tool == "" {
			tool = meta.PathKey
		}
		errMsg := ""
		if hit == "" {
			errMsg = "未检测到 " + strings.Join(meta.Tools, "/")
		} else if !extraOk {
			errMsg = "缺少配套运行时"
		}
		stdID := ver
		if stdID == "" {
			stdID = "latest"
		}
		label := meta.Name
		if ver != "" {
			label = meta.Name + " " + ver
		}
		put(id, map[string]any{
			"ok": hit != "" && extraOk, "path": hit, "extraPath": extraPath, "version": version,
			"tool": tool, "standards": []map[string]any{{"id": stdID, "label": label, "ok": hit != "" && extraOk}},
			"error": errMsg,
		})
	}

	compilers["gdb"] = map[string]any{
		"ok": gdb != "", "path": gdb, "version": gdbVerRaw,
		"standards": []map[string]any{}, "required": false,
	}

	cfgCopy := map[string]string{}
	for k, v := range cfgPaths {
		cfgCopy[k] = v
	}
	return map[string]any{
		"platform":        platformName(),
		"arch":            archName(),
		"checkedAt":       store.NowISO(),
		"pathsConfigured": cfgCopy,
		"compilers":       compilers,
	}
}

func winPath(isWindows bool, p string) string {
	if isWindows {
		return p
	}
	return ""
}

func unixPath(isWindows bool, p string) string {
	if !isWindows {
		return p
	}
	return ""
}

func winOrUnix(isWindows bool, winDir, winName, unixDir, unixName string) string {
	if isWindows {
		if winDir != "" {
			return filepath.Join(winDir, winName)
		}
		return ""
	}
	if unixDir != "" {
		return filepath.Join(unixDir, unixName)
	}
	return ""
}

func companion(dir, name string) string {
	if dir == "" {
		return ""
	}
	if isWin {
		return firstExisting(filepath.Join(dir, name+".exe"), filepath.Join(dir, name+".bat"), filepath.Join(dir, name+".cmd"))
	}
	return firstExisting(filepath.Join(dir, name))
}
