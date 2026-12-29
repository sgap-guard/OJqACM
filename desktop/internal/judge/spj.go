// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package judge

import (
	"fmt"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
)

// 特殊评判（Special Judge）：float 内置浮点比较；code 自定义校验器（C/C++/Python）。
const (
	checkerCompileTimeoutMs = 30000
	checkerRunTimeoutMs     = 10000
)

var numericTokenRe = regexp.MustCompile("^[+-]?(\\d+\\.?\\d*|\\.\\d+)([eE][+-]?\\d+)?$")

func clampEpsValue(v any, present bool) float64 {
	if !present {
		return 1e-6
	}
	n, ok := toNumber(v)
	if !ok || math.IsNaN(n) || math.IsInf(n, 0) || n < 0 {
		return 1e-6
	}
	if n < 1e-12 {
		n = 1e-12
	}
	if n > 1 {
		n = 1
	}
	return n
}

func clipText(s string) string {
	r := []rune(s)
	if len(r) > 80 {
		return string(r[:80]) + "…"
	}
	return s
}

// jsToExponential 模拟 JS 的 toExponential(digits)：指数不补前导零（1.00e-6）。
func jsToExponential(v float64, digits int) string {
	s := strconv.FormatFloat(v, 'e', digits, 64)
	i := strings.IndexAny(s, "eE")
	if i < 0 {
		return s
	}
	mant, exp := s[:i], s[i+1:]
	sign := ""
	if strings.HasPrefix(exp, "+") || strings.HasPrefix(exp, "-") {
		sign = exp[:1]
		exp = exp[1:]
	}
	exp = strings.TrimLeft(exp, "0")
	if exp == "" {
		exp = "0"
	}
	return mant + "e" + sign + exp
}

// floatCompare 逐 token 比较：两边都能解析为有限实数时按 |a-b| <= eps + eps*|b| 判定。
func floatCompare(actual, expected string, epsRaw any, present bool) (string, string) {
	eps := clampEpsValue(epsRaw, present)
	A := tokensOf(actual)
	E := tokensOf(expected)
	if len(A) != len(E) {
		return "wa", fmt.Sprintf("输出项数不一致：期望 %d 项，实际 %d 项", len(E), len(A))
	}
	for i := range E {
		a := A[i]
		e := E[i]
		if a == e {
			continue
		}
		na, errA := strconv.ParseFloat(a, 64)
		ne, errE := strconv.ParseFloat(e, 64)
		bothNumeric := a != "" && e != "" && errA == nil && errE == nil &&
			!math.IsNaN(na) && !math.IsInf(na, 0) && !math.IsNaN(ne) && !math.IsInf(ne, 0) &&
			numericTokenRe.MatchString(a) && numericTokenRe.MatchString(e)
		if bothNumeric {
			tol := eps + eps*math.Abs(ne)
			if math.Abs(na-ne) <= tol {
				continue
			}
			return "wa", fmt.Sprintf("第 %d 项超出误差：期望 %s，实际 %s（允许误差 %s）", i+1, e, a, jsToExponential(tol, 2))
		}
		return "wa", fmt.Sprintf("第 %d 项不一致：期望 \"%s\"，实际 \"%s\"", i+1, clipText(e), clipText(a))
	}
	return "ac", ""
}

// isSpecial 判断题目是否启用特殊评判。
func isSpecial(problem map[string]any) bool {
	return problem != nil && asString(problem, "judgeType") == "special"
}

// normalizeSpecial 规范化题目的特殊评判配置（供后续题目写接口使用）。
func normalizeSpecial(raw any) map[string]any {
	src := asMap(raw)
	if src == nil {
		src = map[string]any{}
	}
	mode := "float"
	if asString(src, "mode") == "code" {
		mode = "code"
	}
	lang := "cpp"
	if l := asString(src, "lang"); l == "c" || l == "cpp" || l == "python" {
		lang = l
	}
	v, present := src["eps"]
	eps := clampEpsValue(v, present)
	code := ""
	if s, ok := src["code"].(string); ok {
		code = sliceText(s, 200000)
	}
	return map[string]any{"mode": mode, "eps": eps, "lang": lang, "code": code}
}

func compilerFor(env map[string]any, lang string) map[string]any {
	if env == nil {
		return nil
	}
	compilers := asMap(env["compilers"])
	if compilers == nil {
		return nil
	}
	c := asMap(compilers[lang])
	if c == nil || !asBool(c, "ok") {
		return nil
	}
	return c
}

// runCustomLocal 在本机进程内编译并运行自定义校验器。
func (j *Judge) runCustomLocal(spec map[string]any, cases []map[string]any, dir string) map[string]any {
	lang := asString(spec, "lang")
	if lang == "" {
		lang = "cpp"
	}
	code := asString(spec, "code")
	comp := compilerFor(j.Env(), lang)
	if comp == nil {
		return map[string]any{"ok": false, "error": "未检测到 " + lang + " 编译器，无法运行自定义校验器"}
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return map[string]any{"ok": false, "error": "无法创建校验器目录: " + err.Error()}
	}
	runCmd := ""
	var runArgs []string
	if lang == "python" {
		src := filepath.Join(dir, "checker.py")
		if err := os.WriteFile(src, []byte(code), 0o644); err != nil {
			return map[string]any{"ok": false, "error": "无法写入校验器: " + err.Error()}
		}
		runCmd = asString(comp, "path")
		runArgs = []string{"-X", "utf8", src}
	} else {
		ext := "cpp"
		std := "gnu++17"
		if lang == "c" {
			ext = "c"
			std = "gnu17"
		}
		src := filepath.Join(dir, "checker."+ext)
		exeName := "checker"
		if isWindows {
			exeName = "checker.exe"
		}
		exe := filepath.Join(dir, exeName)
		if err := os.WriteFile(src, []byte(code), 0o644); err != nil {
			return map[string]any{"ok": false, "error": "无法写入校验器: " + err.Error()}
		}
		args := []string{"-std=" + std, "-O2", "-pipe", src, "-o", exe}
		if lang == "c" {
			args = append(args, "-lm")
		}
		c := j.execCapture(asString(comp, "path"), args, execOpts{Cwd: dir, Timeout: checkerCompileTimeoutMs})
		if c.Code != 0 {
			msg := sliceText(firstNonEmpty(c.Stderr, c.Stdout, "未知错误"), 4000)
			return map[string]any{"ok": false, "error": "校验器编译失败：" + msg}
		}
		runCmd = exe
	}
	results := make([]map[string]any, 0, len(cases))
	for i, c := range cases {
		caseDir := filepath.Join(dir, "spj"+strconv.Itoa(i+1))
		if err := os.MkdirAll(caseDir, 0o755); err != nil {
			results = append(results, map[string]any{"idx": i + 1, "status": "se", "msg": "无法创建校验目录: " + err.Error()})
			continue
		}
		inFile := filepath.Join(caseDir, "input.txt")
		ansFile := filepath.Join(caseDir, "answer.txt")
		outFile := filepath.Join(caseDir, "output.txt")
		_ = os.WriteFile(inFile, []byte(asString(c, "input")), 0o644)
		_ = os.WriteFile(ansFile, []byte(asString(c, "answer")), 0o644)
		_ = os.WriteFile(outFile, []byte(asString(c, "output")), 0o644)
		args := append(append([]string{}, runArgs...), inFile, ansFile, outFile)
		envFull := fullProcessEnv()
		envFull["PYTHONIOENCODING"] = "utf-8"
		envFull["PYTHONUTF8"] = "1"
		envFull["PYTHONDONTWRITEBYTECODE"] = "1"
		r := j.execCapture(runCmd, args, execOpts{Cwd: caseDir, Timeout: checkerRunTimeoutMs, Env: envFull})
		if r.SpawnError {
			results = append(results, map[string]any{"idx": i + 1, "status": "se", "msg": "校验器无法启动：" + clipText(r.Stderr)})
			continue
		}
		if r.Code == 0 {
			results = append(results, map[string]any{"idx": i + 1, "status": "ac", "msg": sliceText(strings.TrimSpace(r.Stdout), 300)})
		} else {
			reason := strings.TrimSpace(firstNonEmpty(r.Stderr, r.Stdout, fmt.Sprintf("校验器判定不通过（退出码 %d）", r.Code)))
			results = append(results, map[string]any{"idx": i + 1, "status": "wa", "msg": sliceText(reason, 500)})
		}
	}
	return map[string]any{"ok": true, "cases": results}
}

func firstNonEmpty(list ...string) string {
	for _, s := range list {
		if strings.TrimSpace(s) != "" {
			return s
		}
	}
	return ""
}
