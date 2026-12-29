// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package judge

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"ojqacm/desktop/internal/store"
)

func findTool(cands ...string) string {
	for _, c := range cands {
		if c == "" {
			continue
		}
		if st, err := os.Stat(c); err == nil && !st.IsDir() {
			return c
		}
	}
	for _, c := range cands {
		if c == "" {
			continue
		}
		if p, err := exec.LookPath(c); err == nil {
			return p
		}
	}
	return ""
}

// realEnv 用本机实际编译器构造与 /api/env 同构的环境（测试用）。
func realEnv(t *testing.T) map[string]any {
	t.Helper()
	gcc := findTool("D:\\mingw64\\bin\\gcc.exe", "gcc")
	gpp := findTool("D:\\mingw64\\bin\\g++.exe", "g++")
	py := findTool("D:\\Program Files\\Python315\\python.exe", "D:\\Program Files\\Python315\\python3.exe", "python3", "python")
	javac := findTool("C:\\Program Files\\Common Files\\Oracle\\Java\\javapath\\javac.exe", "javac")
	java := ""
	if javac != "" {
		java = findTool(filepath.Join(filepath.Dir(javac), "java.exe"), filepath.Join(filepath.Dir(javac), "java"), "java")
	}
	goExe := findTool("D:\\Program Files\\Go\\bin\\go.exe", "go")

	comp := map[string]any{}
	comp["c"] = map[string]any{"ok": gcc != "", "path": gcc, "standards": []map[string]any{{"id": "gnu17", "label": "GNU C17", "ok": gcc != ""}}}
	comp["cpp"] = map[string]any{"ok": gpp != "", "path": gpp, "standards": []map[string]any{{"id": "gnu++17", "label": "GNU C++17", "ok": gpp != ""}}}
	comp["python"] = map[string]any{"ok": py != "", "path": py, "standards": []map[string]any{{"id": "pyt", "label": "Python", "ok": py != ""}}}
	comp["java"] = map[string]any{"ok": javac != "" && java != "", "path": javac, "javacPath": javac, "javaPath": java,
		"standards": []map[string]any{{"id": "17", "label": "Java 17", "ok": javac != "" && java != ""}}}
	comp["go"] = map[string]any{"ok": goExe != "", "path": goExe, "standards": []map[string]any{{"id": "1.26", "label": "Go 1.26", "ok": goExe != ""}}}
	for _, id := range []string{"c", "cpp", "python", "java", "go"} {
		if m := comp[id].(map[string]any); !m["ok"].(bool) {
			t.Logf("测试环境未检测到 %s 编译器，相关子用例将跳过", id)
		}
	}
	return map[string]any{"platform": "win32", "compilers": comp}
}

var sidCounter int64

func nextTestSID() string {
	n := atomic.AddInt64(&sidCounter, 1)
	return fmt.Sprintf("T%013d", n+time.Now().UnixMilli()%1000000*1000000)
}

func newTestJudge(t *testing.T, env map[string]any) (*Judge, *store.Store) {
	t.Helper()
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	j := New(st, Options{Env: env})
	t.Cleanup(j.Shutdown)
	return j, st
}

func addTestProblem(t *testing.T, st *store.Store, p map[string]any) {
	t.Helper()
	err := st.Update(func(s *store.State) error {
		s.Problems = append(s.Problems, p)
		return nil
	})
	if err != nil {
		t.Fatalf("add problem: %v", err)
	}
}

func addTestSubmission(t *testing.T, st *store.Store, sid, problemID, lang, std, code string, o2 bool) {
	t.Helper()
	sub := map[string]any{
		"sid": sid, "problemId": problemID, "user": "user", "lang": lang, "std": std, "o2": o2,
		"code": code, "listId": "", "phase": "queued", "status": "", "timeMs": 0, "memoryKB": 0,
		"score": 0, "maxScore": 0, "passCount": 0, "totalCount": 0, "cases": []any{},
		"createdAt": store.NowISO(),
	}
	err := st.Update(func(s *store.State) error {
		s.Submissions = append(s.Submissions, sub)
		return s.Save("submissions")
	})
	if err != nil {
		t.Fatalf("add submission: %v", err)
	}
}

func waitSubmission(t *testing.T, st *store.Store, sid string, timeout time.Duration) map[string]any {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		var out map[string]any
		st.View(func(s *store.State) {
			for _, sub := range s.Submissions {
				if sub != nil && asString(sub, "sid") == sid {
					out = cloneJSON(sub)
					break
				}
			}
		})
		if out != nil && asString(out, "phase") == "done" {
			return out
		}
		time.Sleep(50 * time.Millisecond)
	}
	t.Fatalf("等待提交 %s 判题超时", sid)
	return nil
}

func judgeOne(t *testing.T, j *Judge, st *store.Store, problemID, lang, std, code string, o2 bool) map[string]any {
	t.Helper()
	sid := nextTestSID()
	addTestSubmission(t, st, sid, problemID, lang, std, code, o2)
	j.EnqueueSubmission(sid)
	return waitSubmission(t, st, sid, 60*time.Second)
}

func hasToolEnv(env map[string]any, id string) bool {
	comp := getCompilers(env)
	return comp != nil && asBool(asMap(comp[id]), "ok")
}

const cppAC = "#include <iostream>\nint main(){long long a,b;std::cin>>a>>b;std::cout<<a+b<<\"\\n\";return 0;}\n"
const cppWA = "#include <iostream>\nint main(){long long a,b;std::cin>>a>>b;std::cout<<a-b<<\"\\n\";return 0;}\n"

func TestLocalBackendJudgeIntegration(t *testing.T) {
	t.Setenv("OJQ_SANDBOX", "local")
	env := realEnv(t)
	j, st := newTestJudge(t, env)
	if b := j.ActiveBackend(); b != "local" {
		t.Fatalf("强制 local 后 ActiveBackend=%s", b)
	}
	addTestProblem(t, st, map[string]any{
		"id": "T0001", "title": "A+B", "timeLimit": 1000, "memoryLimit": 256, "strictOutput": false,
		"tests": []any{
			map[string]any{"input": "1 2\n", "output": "3\n"},
			map[string]any{"input": "10 20\n", "output": "30\n"},
		},
	})
	if !hasToolEnv(env, "cpp") {
		t.Skip("未检测到 g++，跳过 C++ 用例")
	}

	t.Run("AC", func(t *testing.T) {
		sub := judgeOne(t, j, st, "T0001", "cpp", "gnu++17", cppAC, true)
		if sub["status"] != "ac" || asInt(sub["passCount"], 0) != 2 || asInt(sub["score"], 0) != 100 || asInt(sub["maxScore"], 0) != 100 {
			t.Fatalf("AC sub=%v", sub)
		}
		if sub["judgedBy"] != "local" {
			t.Fatalf("judgedBy=%v", sub["judgedBy"])
		}
		cases := asSlice(sub["cases"])
		if len(cases) != 2 {
			t.Fatalf("cases=%d", len(cases))
		}
		for _, c := range cases {
			cm := asMap(c)
			if cm["status"] != "ac" || asInt(cm["points"], 0) != 50 {
				t.Fatalf("case=%v", cm)
			}
			if asInt(cm["timeMs"], 0) < 1 {
				t.Fatalf("timeMs=%v", cm["timeMs"])
			}
			if _, hasOut := cm["outputText"]; hasOut {
				t.Fatalf("finalized case should not contain outputText")
			}
		}
	})

	t.Run("WA", func(t *testing.T) {
		sub := judgeOne(t, j, st, "T0001", "cpp", "gnu++17", cppWA, true)
		if sub["status"] != "wa" || asInt(sub["score"], 0) != 0 {
			t.Fatalf("WA sub=%v", sub)
		}
		first := asMap(asSlice(sub["cases"])[0])
		if first["status"] != "wa" || first["msg"] != "答案错误" || first["diff"] == nil {
			t.Fatalf("case=%v", first)
		}
		if asString(first, "actualText") == "" {
			t.Fatalf("actualText empty")
		}
	})

	t.Run("PE", func(t *testing.T) {
		addTestProblem(t, st, map[string]any{
			"id": "T0002", "title": "PE", "timeLimit": 1000, "memoryLimit": 256, "strictOutput": false,
			"tests": []any{map[string]any{"input": "3 4\n", "output": "3\n4\n"}},
		})
		code := "#include <iostream>\nint main(){int a,b;std::cin>>a>>b;std::cout<<a<<\" \"<<b<<std::endl;return 0;}\n"
		sub := judgeOne(t, j, st, "T0002", "cpp", "gnu++17", code, true)
		if sub["status"] != "pe" {
			t.Fatalf("PE sub=%v", sub)
		}
		first := asMap(asSlice(sub["cases"])[0])
		if first["msg"] != "格式错误（内容一致但换行/空白不同）" {
			t.Fatalf("msg=%v", first["msg"])
		}
	})

	t.Run("CE", func(t *testing.T) {
		sub := judgeOne(t, j, st, "T0001", "cpp", "gnu++17", "int main( {\n", true)
		if sub["status"] != "ce" || asString(sub, "compileError") == "" {
			t.Fatalf("CE sub=%v", sub)
		}
		if asInt(sub["memoryKB"], 0) != 0 || len(asSlice(sub["cases"])) != 0 {
			t.Fatalf("CE fields=%v", sub)
		}
	})

	t.Run("RE", func(t *testing.T) {
		sub := judgeOne(t, j, st, "T0001", "cpp", "gnu++17", "int main(){return 3;}\n", true)
		if sub["status"] != "re" {
			t.Fatalf("RE sub=%v", sub)
		}
		first := asMap(asSlice(sub["cases"])[0])
		if !strings.Contains(asString(first, "msg"), "运行错误（退出码 3）") {
			t.Fatalf("msg=%v", first["msg"])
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
		if !strings.Contains(asString(first, "msg"), "运行超时（限制 200 ms）") {
			t.Fatalf("msg=%v", first["msg"])
		}
	})

	t.Run("PythonAC", func(t *testing.T) {
		if !hasToolEnv(env, "python") {
			t.Skip("未检测到 Python")
		}
		code := "a, b = map(int, input().split())\nprint(a + b)\n"
		sub := judgeOne(t, j, st, "T0001", "python", "pyt", code, false)
		if sub["status"] != "ac" {
			t.Fatalf("Python sub=%v", sub)
		}
	})

	t.Run("JavaAC", func(t *testing.T) {
		if !hasToolEnv(env, "java") {
			t.Skip("未检测到 Java")
		}
		code := "import java.util.*;\npublic class Main { public static void main(String[] a){ Scanner s=new Scanner(System.in); System.out.println(s.nextLong()+s.nextLong()); } }\n"
		sub := judgeOne(t, j, st, "T0001", "java", "17", code, false)
		if sub["status"] != "ac" {
			t.Fatalf("Java sub=%v", sub)
		}
	})

	t.Run("SPJFloat", func(t *testing.T) {
		addTestProblem(t, st, map[string]any{
			"id": "T0004", "title": "SPJ float", "timeLimit": 1000, "memoryLimit": 256, "strictOutput": false,
			"judgeType": "special", "specialJudge": map[string]any{"mode": "float", "eps": 1e-6},
			"tests": []any{map[string]any{"input": "1\n", "output": "1.5\n"}},
		})
		okCode := "#include <cstdio>\nint main(){puts(\"1.5000001\");return 0;}\n"
		sub := judgeOne(t, j, st, "T0004", "cpp", "gnu++17", okCode, true)
		if sub["status"] != "ac" {
			t.Fatalf("SPJ float ac sub=%v", sub)
		}
		badCode := "#include <cstdio>\nint main(){puts(\"1.6\");return 0;}\n"
		sub = judgeOne(t, j, st, "T0004", "cpp", "gnu++17", badCode, true)
		if sub["status"] != "wa" {
			t.Fatalf("SPJ float wa sub=%v", sub)
		}
		first := asMap(asSlice(sub["cases"])[0])
		if !strings.Contains(asString(first, "msg"), "超出误差") {
			t.Fatalf("msg=%v", first["msg"])
		}
	})

	t.Run("SPJCode", func(t *testing.T) {
		checker := "#include <bits/stdc++.h>\nusing namespace std;\nint main(int argc,char**argv){ifstream a(argv[2]),o(argv[3]);long long x,y; if(!(a>>x)) return 1; if(!(o>>y)) return 1; return x==y?0:1;}\n"
		addTestProblem(t, st, map[string]any{
			"id": "T0005", "title": "SPJ code", "timeLimit": 1000, "memoryLimit": 256, "strictOutput": false,
			"judgeType": "special", "specialJudge": map[string]any{"mode": "code", "lang": "cpp", "code": checker},
			"tests": []any{map[string]any{"input": "5\n", "output": "5\n"}},
		})
		good := "#include <iostream>\nint main(){std::cout<<5<<std::endl;}\n"
		sub := judgeOne(t, j, st, "T0005", "cpp", "gnu++17", good, true)
		if sub["status"] != "ac" {
			t.Fatalf("SPJ code ac sub=%v", sub)
		}
		bad := "#include <iostream>\nint main(){std::cout<<6<<std::endl;}\n"
		sub = judgeOne(t, j, st, "T0005", "cpp", "gnu++17", bad, true)
		if sub["status"] != "wa" {
			t.Fatalf("SPJ code wa sub=%v", sub)
		}
	})

	t.Run("RunOnce", func(t *testing.T) {
		res := j.RunOnce(&RunPayload{
			Problem:  map[string]any{"timeLimit": 1000, "memoryLimit": 256, "strictOutput": false},
			RunTests: []map[string]any{{"input": "2 3\n", "custom": true, "output": ""}},
			Lang:     "cpp", Std: "gnu++17", Code: cppAC, O2: true,
		})
		if res["ok"] != true || res["judgedBy"] != "local" || res["status"] != "ac" {
			t.Fatalf("runOnce result=%v", res)
		}
		first := asMapSlice(res["cases"])[0]
		if first["status"] != "ok" || normalizeLoose(asString(first, "outputText")) != "5" {
			t.Fatalf("run case=%v", first)
		}
		badRes := j.RunOnce(&RunPayload{
			Problem:  map[string]any{"timeLimit": 1000, "memoryLimit": 256, "strictOutput": false},
			RunTests: []map[string]any{{"input": "1 1\n", "custom": true, "output": ""}},
			Lang:     "cpp", Std: "gnu++17", Code: "int main( {", O2: true,
		})
		if badRes["ok"] != false || asString(badRes, "compileError") == "" {
			t.Fatalf("runOnce compile error=%v", badRes)
		}
	})
}

func TestSandboxStateLocal(t *testing.T) {
	t.Setenv("OJQ_SANDBOX", "local")
	j, _ := newTestJudge(t, map[string]any{})
	st := j.SandboxState()
	if st["backend"] != "local" || st["mode"] != "local" {
		t.Fatalf("state=%v", st)
	}
	if runtime.GOOS == "windows" && st["platform"] != "win32" {
		t.Fatalf("platform=%v", st["platform"])
	}
	if st["isolate"] == nil {
		t.Fatalf("isolate missing")
	}
}
