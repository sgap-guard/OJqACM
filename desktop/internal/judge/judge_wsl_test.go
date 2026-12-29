// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package judge

import (
	"runtime"
	"strings"
	"testing"
	"time"
)

// TestWSLBackendJudgeIntegration 在 Windows + WSL2（含 isolate）环境验证 WSL 判题执行器；
// 没有可用 WSL2 时自动跳过。WSL 执行器需显式 OJQ_SANDBOX=wsl 启用（Windows 默认使用本机进程）。
func TestWSLBackendJudgeIntegration(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("仅在 Windows 上测试 WSL 执行器")
	}
	t.Setenv("OJQ_SANDBOX", "wsl")
	env := realEnv(t)
	j, st := newTestJudge(t, env)
	backend := j.ActiveBackend()
	if backend != "isolate" {
		state := j.SandboxState()
		iso, _ := state["isolate"].(map[string]any)
		t.Skipf("当前未启用 WSL isolate（%v），跳过 WSL 执行器测试", iso["reason"])
	}
	state := j.SandboxState()
	if state["runner"] != "wsl" || state["platform"] != "win32" {
		t.Fatalf("sandbox state=%v", state)
	}
	iso, _ := state["isolate"].(map[string]any)
	if iso["available"] != true || asString(iso, "version") == "" || asString(iso, "distro") == "" {
		t.Fatalf("isolate info=%v", iso)
	}

	addTestProblem(t, st, map[string]any{
		"id": "T0001", "title": "A+B", "timeLimit": 1000, "memoryLimit": 256, "strictOutput": false,
		"tests": []any{
			map[string]any{"input": "1 2\n", "output": "3\n"},
			map[string]any{"input": "10 20\n", "output": "30\n"},
		},
	})

	t.Run("CppAC", func(t *testing.T) {
		sub := judgeOne(t, j, st, "T0001", "cpp", "gnu++17", cppAC, true)
		if sub["status"] != "ac" || asInt(sub["passCount"], 0) != 2 || asInt(sub["score"], 0) != 100 {
			t.Fatalf("AC sub=%v", sub)
		}
		if sub["judgedBy"] != "isolate" {
			t.Fatalf("judgedBy=%v", sub["judgedBy"])
		}
		for _, c := range asSlice(sub["cases"]) {
			cm := asMap(c)
			if cm["status"] != "ac" || asInt(cm["timeMs"], 0) < 1 {
				t.Fatalf("case=%v", cm)
			}
		}
	})

	t.Run("CppWA", func(t *testing.T) {
		sub := judgeOne(t, j, st, "T0001", "cpp", "gnu++17", cppWA, true)
		if sub["status"] != "wa" {
			t.Fatalf("WA sub=%v", sub)
		}
	})

	t.Run("CppCE", func(t *testing.T) {
		sub := judgeOne(t, j, st, "T0001", "cpp", "gnu++17", "int main( {", true)
		if sub["status"] != "ce" || asString(sub, "compileError") == "" {
			t.Fatalf("CE sub=%v", sub)
		}
		if !strings.Contains(strings.ToLower(asString(sub, "compileError")), "main") && asString(sub, "compileError") == "" {
			t.Fatalf("compileError=%v", sub["compileError"])
		}
	})

	t.Run("CppRE", func(t *testing.T) {
		sub := judgeOne(t, j, st, "T0001", "cpp", "gnu++17", "int main(){return 3;}\n", true)
		if sub["status"] != "re" {
			t.Fatalf("RE sub=%v", sub)
		}
	})

	t.Run("PythonAC", func(t *testing.T) {
		code := "a, b = map(int, input().split())\nprint(a + b)\n"
		sub := judgeOne(t, j, st, "T0001", "python", "pyt", code, false)
		if sub["status"] != "ac" {
			t.Fatalf("Python sub=%v", sub)
		}
		if sub["judgedBy"] != "isolate" {
			t.Fatalf("judgedBy=%v", sub["judgedBy"])
		}
	})

	t.Run("JavaAC", func(t *testing.T) {
		code := "import java.util.*;\npublic class Main { public static void main(String[] a){ Scanner s=new Scanner(System.in); System.out.println(s.nextLong()+s.nextLong()); } }\n"
		sub := judgeOne(t, j, st, "T0001", "java", "17", code, false)
		if sub["status"] != "ac" {
			t.Fatalf("Java sub=%v", sub)
		}
	})

	t.Run("GoAC", func(t *testing.T) {
		code := "package main\nimport \"fmt\"\nfunc main(){ var a,b int64; fmt.Scan(&a,&b); fmt.Println(a+b) }\n"
		sub := judgeOne(t, j, st, "T0001", "go", "1.26", code, false)
		if sub["status"] != "ac" {
			t.Fatalf("Go sub=%v", sub)
		}
	})

	t.Run("TLE", func(t *testing.T) {
		addTestProblem(t, st, map[string]any{
			"id": "T0003", "title": "TLE", "timeLimit": 200, "memoryLimit": 256, "strictOutput": false,
			"tests": []any{map[string]any{"input": "", "output": "0\n"}},
		})
		sub := judgeOne(t, j, st, "T0003", "cpp", "gnu++17", "int main(){volatile unsigned long long x=0;for(;;)x++;}\n", true)
		if sub["status"] != "tle" {
			t.Fatalf("TLE sub=%v", sub)
		}
		first := asMap(asSlice(sub["cases"])[0])
		if !strings.Contains(asString(first, "msg"), "运行超时") {
			t.Fatalf("msg=%v", first["msg"])
		}
	})

	t.Run("RunOnce", func(t *testing.T) {
		res := j.RunOnce(&RunPayload{
			Problem:  map[string]any{"timeLimit": 1000, "memoryLimit": 256, "strictOutput": false},
			RunTests: []map[string]any{{"input": "4 5\n", "custom": true, "output": ""}},
			Lang:     "cpp", Std: "gnu++17", Code: cppAC, O2: true,
		})
		if res["ok"] != true || res["judgedBy"] != "isolate" || res["status"] != "ac" {
			t.Fatalf("runOnce=%v", res)
		}
		first := asMapSlice(res["cases"])[0]
		if first["status"] != "ok" || first["outputText"] != "9\n" {
			t.Fatalf("run case=%v", first)
		}
	})
}

var _ = time.Now
