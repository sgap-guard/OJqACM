// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package judge

import (
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"ojqacm/desktop/internal/langs"
)

// compileCtx 编译产出（供后续测试点运行）。
type compileCtx struct {
	Exe     string
	Kind    string // java / scala / dotnet / mono / interp
	Src     string
	RunCmd  string
	RunArgs []string
	RunEnv  map[string]string
	JavaJar string
}

type compileOutcome struct {
	Ok    bool
	Error string
	Ctx   *compileCtx
}

var publicClassRe = regexp.MustCompile("public\\s+(?:final\\s+)?class\\s+(\\w+)")

var clangHeaderRe = regexp.MustCompile("(?i)#\\s*include\\s*[<\"]bits/stdc\\+\\+\\.h[>\"]")

func isCLangKey(lang string) bool { return lang == "c" || lang == "c_clang" }
func isCxxLangKey(lang string) bool {
	return lang == "c" || lang == "cpp" || lang == "c_clang" || lang == "cpp_clang"
}
func isClangKey(lang string) bool { return lang == "c_clang" || lang == "cpp_clang" }

func clangHeaderError(lang, code string) string {
	if !isClangKey(lang) || !clangHeaderRe.MatchString(code) {
		return ""
	}
	return "编译错误：" + langs.ByID[lang].Name + " 模式不允许使用万能头 <bits/stdc++.h>，请改为显式包含所需的 C/C++ 标准头文件。"
}

func getCompilers(env map[string]any) map[string]any {
	if env == nil {
		return nil
	}
	return asMap(env["compilers"])
}

// cxxBuildArgs C/C++ 编译参数：判题编译与启动基线校准程序必须使用同一套参数。
func cxxBuildArgs(langKey, std string, stackKB int, src, exe string, o2 bool) []string {
	args := []string{"-std=" + std}
	if isClangKey(langKey) {
		args = append(args, "-pedantic-errors")
	}
	if o2 {
		args = append(args, "-O2")
	}
	args = append(args, "-pipe", "-finput-charset=UTF-8")
	if isWindows {
		stack := 67108864
		if stackKB > 0 {
			stack = stackKB * 1024
			if stackKB < 64 {
				stack = 64 * 1024
			}
		}
		args = append(args, "-Wl,--stack,"+itoa(stack))
	}
	args = append(args, src, "-o", exe)
	if isCLangKey(langKey) {
		args = append(args, "-lm")
	}
	return args
}

func itoa(n int) string {
	return strings.TrimSpace(jsonNumber(n))
}

func jsonNumber(n int) string {
	b, _ := json.Marshal(n)
	return string(b)
}

func sliceErrText(s string) string {
	s = strings.TrimSpace(s)
	if s == "" {
		return "编译失败"
	}
	return sliceRunes(s, 8000)
}

// compileSubmission 统一编译入口：与 lib/judge.js 的 compileSubmission 保持一致。
func (j *Judge) compileSubmission(langKey, std, code string, o2 bool, dir string, stackLimitKB int) compileOutcome {
	meta, ok := langs.ByID[langKey]
	if !ok {
		return compileOutcome{Error: "不支持的语言: " + langKey}
	}
	comp := asMap(j.Env()["compilers"])
	if comp == nil {
		comp = map[string]any{}
	}
	tool := asMap(comp[langKey])
	if tool == nil {
		tool = map[string]any{}
	}
	if !asBool(tool, "ok") {
		errMsg := asString(tool, "error")
		if errMsg == "" {
			errMsg = "未检测到 " + meta.Name + " 工具链"
		}
		return compileOutcome{Error: errMsg + "，请在设置中检查路径。"}
	}
	stackKB := stackLimitKB
	if stackKB < 0 {
		stackKB = 0
	}
	write := func(name, content string) string {
		fp := filepath.Join(dir, name)
		_ = os.WriteFile(fp, []byte(content), 0o644)
		return fp
	}
	exeName := "main"
	if isWindows {
		exeName = "main.exe"
	}
	exe := filepath.Join(dir, exeName)

	runCompile := func(cmdName string, args []string, env map[string]string) (bool, string) {
		r := j.execCapture(cmdName, args, execOpts{Cwd: dir, Timeout: compileTimeoutMs, Env: env})
		if r.TimedOut {
			return false, "编译超时（超过 " + itoa(compileTimeoutMs/1000) + " 秒）"
		}
		if r.SpawnError {
			return false, "无法启动编译器: " + r.Stderr
		}
		if r.Code != 0 {
			text := r.Stderr
			if text == "" {
				text = r.Stdout
			}
			return false, sliceErrText(text)
		}
		return true, ""
	}

	toolPath := asString(tool, "path")
	if err := clangHeaderError(langKey, code); err != "" {
		return compileOutcome{Error: err}
	}
	switch langKey {
	case "c", "cpp", "c_clang", "cpp_clang":
		src := write("Main."+meta.Ext, code)
		args := cxxBuildArgs(langKey, std, stackKB, src, exe, o2)
		if okc, err := runCompile(toolPath, args, nil); !okc {
			return compileOutcome{Error: err}
		}
		return compileOutcome{Ok: true, Ctx: &compileCtx{Exe: exe, Src: src}}

	case "python", "pypy3":
		src := write("Main.py", code)
		env := mergeEnv(baseEnv(), "PYTHONIOENCODING", "utf-8", "PYTHONUTF8", "1", "PYTHONDONTWRITEBYTECODE", "1")
		if langKey == "python" {
			slashed := strings.ReplaceAll(src, "\\", "/")
			quoted, _ := json.Marshal(slashed)
			pyCode := "import py_compile; py_compile.compile(" + string(quoted) + ", doraise=True)"
			r := j.execCapture(toolPath, []string{"-X", "utf8", "-c", pyCode}, execOpts{Cwd: dir, Timeout: 15000, Env: env})
			if r.TimedOut {
				return compileOutcome{Error: "语法检查超时"}
			}
			if r.Code != 0 {
				_ = os.RemoveAll(filepath.Join(dir, "__pycache__"))
				text := r.Stderr
				if text == "" {
					text = r.Stdout
				}
				return compileOutcome{Error: sliceErrText(text)}
			}
			_ = os.RemoveAll(filepath.Join(dir, "__pycache__"))
		}
		return compileOutcome{Ok: true, Ctx: &compileCtx{
			Kind: "interp", Src: src, RunCmd: toolPath,
			RunArgs: []string{"-X", "utf8", "-u", filepath.Base(src)}, RunEnv: env,
		}}

	case "go":
		src := write("Main.go", code)
		env := mergeEnv(baseEnv(),
			"GOCACHE", filepath.Join(dir, ".gocache"),
			"GOPATH", filepath.Join(dir, ".gopath"),
			"GO111MODULE", "off", "GOTOOLCHAIN", "local", "CGO_ENABLED", "0")
		if okc, err := runCompile(toolPath, []string{"build", "-o", exe, src}, env); !okc {
			return compileOutcome{Error: err}
		}
		return compileOutcome{Ok: true, Ctx: &compileCtx{Exe: exe, Src: src}}

	case "java":
		src := write("Main.java", code)
		if okc, err := runCompile(toolPath, []string{"--release", std, "-encoding", "UTF-8", "-d", dir, src}, nil); !okc {
			if m := publicClassRe.FindStringSubmatch(code); len(m) == 2 && m[1] != "Main" {
				err += "\n\n提示：Java 提交必须使用 public class Main。"
			}
			return compileOutcome{Error: err}
		}
		return compileOutcome{Ok: true, Ctx: &compileCtx{Kind: "java", Src: src}}

	case "kotlin":
		src := write("Main.kt", code)
		jar := filepath.Join(dir, "main.jar")
		if okc, err := runCompile(toolPath, []string{"Main.kt", "-include-runtime", "-d", jar}, nil); !okc {
			return compileOutcome{Error: err}
		}
		return compileOutcome{Ok: true, Ctx: &compileCtx{Kind: "java", Src: src, JavaJar: jar}}

	case "scala":
		src := write("Main.scala", code)
		if okc, err := runCompile(toolPath, []string{"Main.scala", "-d", dir}, nil); !okc {
			return compileOutcome{Error: err}
		}
		return compileOutcome{Ok: true, Ctx: &compileCtx{Kind: "scala", Src: src}}

	case "csharp":
		src := write("Main.cs", code)
		write("Main.csproj", "<Project Sdk=\"Microsoft.NET.Sdk\"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net10.0</TargetFramework><ImplicitUsings>enable</ImplicitUsings><Nullable>enable</Nullable><EnableDefaultCompileItems>false</EnableDefaultCompileItems><RestoreIgnoreFailedSources>true</RestoreIgnoreFailedSources></PropertyGroup><ItemGroup><Compile Include=\"Main.cs\" /></ItemGroup></Project>")
		outDir := filepath.Join(dir, "out")
		if okc, err := runCompile(toolPath, []string{"build", "-c", "Release", "-o", outDir, "Main.csproj", "--nologo"}, nil); !okc {
			return compileOutcome{Error: err}
		}
		return compileOutcome{Ok: true, Ctx: &compileCtx{
			Kind: "dotnet", Src: src, RunCmd: toolPath,
			RunArgs: []string{filepath.Join(outDir, "Main.dll")}, RunEnv: baseEnv(),
		}}

	case "mono":
		src := write("Main.cs", code)
		out := filepath.Join(dir, "main.exe")
		if okc, err := runCompile(toolPath, []string{"-out:" + out, "Main.cs"}, nil); !okc {
			return compileOutcome{Error: err}
		}
		return compileOutcome{Ok: true, Ctx: &compileCtx{
			Kind: "mono", Src: src, RunCmd: asString(tool, "extraPath"),
			RunArgs: []string{out}, RunEnv: baseEnv(),
		}}

	case "rust":
		src := write("Main.rs", code)
		if okc, err := runCompile(toolPath, []string{"-O", "Main.rs", "-o", exe}, nil); !okc {
			return compileOutcome{Error: err}
		}
		return compileOutcome{Ok: true, Ctx: &compileCtx{Exe: exe, Src: src}}

	case "swift":
		src := write("Main.swift", code)
		if okc, err := runCompile(toolPath, []string{"-O", "Main.swift", "-o", exe}, nil); !okc {
			return compileOutcome{Error: err}
		}
		return compileOutcome{Ok: true, Ctx: &compileCtx{Exe: exe, Src: src}}

	case "objc":
		src := write("Main.m", code)
		if okc, err := runCompile(toolPath, []string{"-x", "objective-c", "Main.m", "-o", exe, "-lobjc", "-lm"}, nil); !okc {
			return compileOutcome{Error: err}
		}
		return compileOutcome{Ok: true, Ctx: &compileCtx{Exe: exe, Src: src}}

	case "d":
		src := write("Main.d", code)
		base := strings.ToLower(filepath.Base(toolPath))
		var args []string
		if strings.Contains(base, "ldc") {
			args = []string{"-O", "Main.d", "-of=" + exe}
		} else if strings.Contains(base, "gdc") {
			args = []string{"-O2", "Main.d", "-o", exe}
		} else {
			args = []string{"-O", "Main.d", "-of=" + exe}
		}
		if okc, err := runCompile(toolPath, args, nil); !okc {
			return compileOutcome{Error: err}
		}
		return compileOutcome{Ok: true, Ctx: &compileCtx{Exe: exe, Src: src}}

	case "pascal":
		src := write("Main.pas", code)
		if okc, err := runCompile(toolPath, []string{"-O2", "-o" + exe, "Main.pas"}, nil); !okc {
			return compileOutcome{Error: err}
		}
		return compileOutcome{Ok: true, Ctx: &compileCtx{Exe: exe, Src: src}}

	case "haskell":
		src := write("Main.hs", code)
		if okc, err := runCompile(toolPath, []string{"-O2", "-o", exe, "Main.hs"}, nil); !okc {
			return compileOutcome{Error: err}
		}
		return compileOutcome{Ok: true, Ctx: &compileCtx{Exe: exe, Src: src}}

	case "ocaml":
		src := write("Main.ml", code)
		if okc, err := runCompile(toolPath, []string{"-o", exe, "Main.ml"}, nil); !okc {
			return compileOutcome{Error: err}
		}
		return compileOutcome{Ok: true, Ctx: &compileCtx{Exe: exe, Src: src}}

	case "ada":
		src := write("Main.adb", code)
		if okc, err := runCompile(toolPath, []string{"-O2", "-o", exe, "Main.adb"}, nil); !okc {
			return compileOutcome{Error: err}
		}
		return compileOutcome{Ok: true, Ctx: &compileCtx{Exe: exe, Src: src}}

	case "nim":
		src := write("Main.nim", code)
		if okc, err := runCompile(toolPath, []string{"c", "-d:release", "--out:" + exe, "Main.nim"}, nil); !okc {
			return compileOutcome{Error: err}
		}
		return compileOutcome{Ok: true, Ctx: &compileCtx{Exe: exe, Src: src}}

	case "crystal":
		src := write("Main.cr", code)
		if okc, err := runCompile(toolPath, []string{"build", "--release", "-o", exe, "Main.cr"}, nil); !okc {
			return compileOutcome{Error: err}
		}
		return compileOutcome{Ok: true, Ctx: &compileCtx{Exe: exe, Src: src}}

	case "vala":
		src := write("Main.vala", code)
		if okc, err := runCompile(toolPath, []string{"Main.vala", "-o", exe}, nil); !okc {
			return compileOutcome{Error: err}
		}
		return compileOutcome{Ok: true, Ctx: &compileCtx{Exe: exe, Src: src}}

	case "asm":
		src := write("Main.asm", code)
		obj := filepath.Join(dir, "main.o")
		if okc, err := runCompile(toolPath, []string{"-f", "elf64", "Main.asm", "-o", obj}, nil); !okc {
			return compileOutcome{Error: err}
		}
		linker := asString(tool, "extraPath")
		if linker == "" {
			linker = "ld"
		}
		if okc, err := runCompile(linker, []string{"-o", exe, obj}, nil); !okc {
			return compileOutcome{Error: err}
		}
		return compileOutcome{Ok: true, Ctx: &compileCtx{Exe: exe, Src: src}}

	case "ruby":
		src := write("Main.rb", code)
		return interpOutcome(src, toolPath, []string{"Main.rb"})
	case "php":
		src := write("Main.php", code)
		return interpOutcome(src, toolPath, []string{"Main.php"})
	case "javascript":
		src := write("Main.js", code)
		return interpOutcome(src, toolPath, []string{"Main.js"})
	case "typescript":
		src := write("Main.ts", code)
		if okc, err := runCompile(toolPath, []string{"Main.ts", "--outFile", "main.js", "--target", "ES2020", "--module", "none", "--skipLibCheck"}, nil); !okc {
			return compileOutcome{Error: err}
		}
		js := ""
		if c := asMap(comp["javascript"]); c != nil {
			js = asString(c, "path")
		}
		return interpOutcome(src, js, []string{"main.js"})
	case "racket":
		src := write("Main.rkt", code)
		return interpOutcome(src, toolPath, []string{"Main.rkt"})
	case "commonlisp":
		src := write("Main.lisp", code)
		return interpOutcome(src, toolPath, []string{"--script", "Main.lisp"})
	case "lua":
		src := write("Main.lua", code)
		return interpOutcome(src, toolPath, []string{"Main.lua"})
	case "perl":
		src := write("Main.pl", code)
		return interpOutcome(src, toolPath, []string{"Main.pl"})
	case "awk":
		src := write("Main.awk", code)
		return interpOutcome(src, toolPath, []string{"-f", "Main.awk"})
	case "octave":
		src := write("Main.m", code)
		return interpOutcome(src, toolPath, []string{"--no-gui", "--quiet", "Main.m"})
	case "r":
		src := write("Main.R", code)
		return interpOutcome(src, toolPath, []string{"--vanilla", "Main.R"})
	case "prolog":
		src := write("Main.pl", code)
		return interpOutcome(src, toolPath, []string{"-q", "-f", "Main.pl", "-g", "main", "-t", "halt"})
	}
	return compileOutcome{Error: "不支持的语言: " + langKey}
}

func interpOutcome(src, runCmd string, runArgs []string) compileOutcome {
	return compileOutcome{Ok: true, Ctx: &compileCtx{
		Kind: "interp", Src: src, RunCmd: runCmd, RunArgs: runArgs, RunEnv: baseEnv(),
	}}
}
