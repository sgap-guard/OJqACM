// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"ojqacm/desktop/internal/judge"
	"ojqacm/desktop/internal/store"
	"ojqacm/desktop/internal/users"
	"ojqacm/desktop/internal/ws"
)

type staticEnv struct {
	res map[string]any
}

func (s *staticEnv) Detect(force bool) map[string]any { return s.res }

func apiTestJudgeEnv() map[string]any {
	comp := map[string]any{
		"c":      map[string]any{"ok": true, "path": "ojq-no-such-gcc", "standards": []map[string]any{{"id": "gnu17", "ok": true}}},
		"cpp":    map[string]any{"ok": true, "path": "ojq-no-such-g++", "standards": []map[string]any{{"id": "gnu++17", "ok": true}, {"id": "gnu++20", "ok": false}}},
		"python": map[string]any{"ok": true, "path": "ojq-no-such-python", "standards": []map[string]any{{"id": "pyt", "ok": true}}},
	}
	return map[string]any{"platform": "win32", "compilers": comp}
}

func newJudgeTestAPI(t *testing.T) (*httptest.Server, *store.Store, *judge.Judge) {
	t.Helper()
	t.Setenv("OJQ_SANDBOX", "local")
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	um := users.New(st)
	if err := um.EnsureSeed(); err != nil {
		t.Fatalf("EnsureSeed: %v", err)
	}
	envRes := apiTestJudgeEnv()
	se := &staticEnv{res: envRes}
	hub := ws.NewHub()
	hub.StartHeartbeat()
	t.Cleanup(hub.Close)
	j := judge.New(st, judge.Options{
		Env: envRes, Hub: hub,
		Notify: func(user, typ, title, body, link string) { PushNotify(st, user, typ, title, body, link) },
	})
	t.Cleanup(j.Shutdown)
	hs := New(Deps{Store: st, Users: um, Env: se, Judge: j, WS: hub})
	ts := httptest.NewServer(hs)
	t.Cleanup(ts.Close)
	return ts, st, j
}

func loginTestUser(t *testing.T, cl *http.Client, base string) {
	t.Helper()
	code, data := doReq(t, cl, "POST", base+"/api/auth/login", map[string]any{"name": "user", "password": "user"})
	if code != http.StatusOK {
		t.Fatalf("login = %d %s", code, data)
	}
}

func addProblemForTest(t *testing.T, st *store.Store, p map[string]any) {
	t.Helper()
	_ = st.Update(func(s *store.State) error {
		s.Problems = append(s.Problems, p)
		return s.Save("problems")
	})
}

func addSubForTest(t *testing.T, st *store.Store, sid, user, problemID, status, phase string) {
	t.Helper()
	sub := map[string]any{
		"sid": sid, "problemId": problemID, "user": user, "lang": "cpp", "std": "gnu++17", "o2": true,
		"code": "int main(){}", "listId": "", "phase": phase, "status": status, "timeMs": 0, "memoryKB": 0,
		"score": 0, "maxScore": 0, "passCount": 0, "totalCount": 0, "cases": []any{}, "createdAt": store.NowISO(),
	}
	_ = st.Update(func(s *store.State) error {
		s.Submissions = append(s.Submissions, sub)
		return s.Save("submissions")
	})
}

func waitQueueIdle(t *testing.T, j *judge.Judge) {
	t.Helper()
	deadline := time.Now().Add(15 * time.Second)
	for time.Now().Before(deadline) {
		if j.QueueLength() == 0 {
			return
		}
		time.Sleep(30 * time.Millisecond)
	}
	t.Fatalf("判题队列未在期限内清空")
}

func TestJudgeAPIValidation(t *testing.T) {
	ts, st, j := newJudgeTestAPI(t)
	cl := newClient(t)

	code, _ := doReq(t, cl, "POST", ts.URL+"/api/submit", map[string]any{"problemId": "A0001", "lang": "cpp", "std": "gnu++17", "code": "int main(){}"})
	if code != http.StatusUnauthorized {
		t.Fatalf("guest submit = %d, want 401", code)
	}
	loginTestUser(t, cl, ts.URL)

	code, data := doReq(t, cl, "POST", ts.URL+"/api/submit", map[string]any{"problemId": "NO_SUCH", "lang": "cpp", "std": "gnu++17", "code": "x"})
	if code != http.StatusBadRequest || !strings.Contains(string(data), "题目不存在") {
		t.Fatalf("missing problem = %d %s", code, data)
	}
	code, data = doReq(t, cl, "POST", ts.URL+"/api/submit", map[string]any{"problemId": "A0001", "lang": "nope", "std": "gnu++17", "code": "x"})
	if code != http.StatusBadRequest || !strings.Contains(string(data), "不支持的语言") {
		t.Fatalf("bad lang = %d %s", code, data)
	}
	code, data = doReq(t, cl, "POST", ts.URL+"/api/submit", map[string]any{"problemId": "A0001", "lang": "cpp", "std": "bogus", "code": "x"})
	if code != http.StatusBadRequest || !strings.Contains(string(data), "不支持的编译标准: bogus") {
		t.Fatalf("bad std = %d %s", code, data)
	}
	code, data = doReq(t, cl, "POST", ts.URL+"/api/submit", map[string]any{"problemId": "A0001", "lang": "cpp", "std": "gnu++17", "code": "   "})
	if code != http.StatusBadRequest || !strings.Contains(string(data), "代码不能为空") {
		t.Fatalf("empty code = %d %s", code, data)
	}

	addProblemForTest(t, st, map[string]any{"id": "P9001", "title": "limit", "codeLimitKB": 1, "timeLimit": 1000, "memoryLimit": 256, "tests": []any{}})
	code, data = doReq(t, cl, "POST", ts.URL+"/api/submit", map[string]any{"problemId": "P9001", "lang": "cpp", "std": "gnu++17", "code": strings.Repeat("a", 2000)})
	if code != http.StatusBadRequest || !strings.Contains(string(data), "代码长度超过限制") {
		t.Fatalf("over limit = %d %s", code, data)
	}

	// gnu++20 标记 ok=false -> 自动回退到可用标准 gnu++17；假编译器路径启动失败 -> CE
	code, data = doReq(t, cl, "POST", ts.URL+"/api/submit", map[string]any{"problemId": "A0001", "lang": "cpp", "std": "gnu++20", "code": "int main(){}"})
	if code != http.StatusCreated {
		t.Fatalf("submit = %d %s", code, data)
	}
	obj := decodeObj(t, data)
	sid := strVal(obj, "sid")
	if !store.IsSubmissionCode(sid) {
		t.Fatalf("sid=%q not 14 base62", sid)
	}
	waitQueueIdle(t, j)
	code, data = doReq(t, cl, "GET", ts.URL+"/api/submissions/"+sid, nil)
	if code != http.StatusOK {
		t.Fatalf("get sub = %d %s", code, data)
	}
	sub := decodeObj(t, data)
	if sub["std"] != "gnu++17" {
		t.Fatalf("resolved std=%v want gnu++17", sub["std"])
	}
	if sub["phase"] != "done" || sub["status"] != "ce" || asStr(sub["compileError"]) == "" {
		t.Fatalf("sub=%v", sub)
	}
	if sub["user"] != "user" {
		t.Fatalf("user=%v", sub["user"])
	}
	if o2, ok := sub["o2"].(bool); !ok || !o2 {
		t.Fatalf("o2=%v", sub["o2"])
	}
}

func TestJudgeSandboxClearRejudge(t *testing.T) {
	ts, st, j := newJudgeTestAPI(t)
	cl := newClient(t)
	loginTestUser(t, cl, ts.URL)

	code, data := doReq(t, cl, "GET", ts.URL+"/api/sandbox", nil)
	if code != http.StatusOK {
		t.Fatalf("sandbox = %d %s", code, data)
	}
	sb := decodeObj(t, data)
	if sb["backend"] != "local" || sb["mode"] != "local" || sb["platform"] != "win32" {
		t.Fatalf("sandbox=%v", sb)
	}
	if _, ok := sb["isolate"].(map[string]any); !ok {
		t.Fatalf("isolate info missing: %v", sb)
	}
	code, _ = doReq(t, cl, "GET", ts.URL+"/api/sandbox?refresh=1", nil)
	if code != http.StatusOK {
		t.Fatalf("sandbox refresh = %d", code)
	}

	code, data = doReq(t, cl, "POST", ts.URL+"/api/submissions/clear", map[string]any{"confirm": "wrong", "scope": "user"})
	if code != http.StatusBadRequest || !strings.Contains(string(data), "确认词不正确") {
		t.Fatalf("clear wrong confirm = %d %s", code, data)
	}

	addSubForTest(t, st, "AAAAAAAAAAAAA1", "user", "A0001", "ac", "done")
	addSubForTest(t, st, "AAAAAAAAAAAAA2", "other", "A0001", "ac", "done")
	code, data = doReq(t, cl, "POST", ts.URL+"/api/submissions/clear", map[string]any{"confirm": clearConfirmWord, "scope": "user"})
	if code != http.StatusOK {
		t.Fatalf("clear user = %d %s", code, data)
	}
	res := decodeObj(t, data)
	if asFloat(res["removed"]) != 1 || asFloat(res["remaining"]) != 1 || res["scope"] != "user" {
		t.Fatalf("clear user result=%v", res)
	}
	if asFloat(res["problems"]) < 60 {
		t.Fatalf("problems=%v", res["problems"])
	}
	code, data = doReq(t, cl, "POST", ts.URL+"/api/submissions/clear", map[string]any{"confirm": clearConfirmWord})
	if code != http.StatusOK {
		t.Fatalf("clear all = %d %s", code, data)
	}
	if asFloat(decodeObj(t, data)["removed"]) != 1 {
		t.Fatalf("clear all removed=%v", data)
	}

	code, data = doReq(t, cl, "POST", ts.URL+"/api/submissions/BBBBBBBBBBBBB1/rejudge", nil)
	if code != http.StatusNotFound || !strings.Contains(string(data), "提交记录不存在") {
		t.Fatalf("rejudge unknown = %d %s", code, data)
	}
	addSubForTest(t, st, "BBBBBBBBBBBBB2", "user", "GONE_PROBLEM", "wa", "done")
	code, data = doReq(t, cl, "POST", ts.URL+"/api/submissions/BBBBBBBBBBBBB2/rejudge", nil)
	if code != http.StatusBadRequest || !strings.Contains(string(data), "题目已不存在，无法重判") {
		t.Fatalf("rejudge missing problem = %d %s", code, data)
	}

	addSubForTest(t, st, "CCCCCCCCCCCCC1", "user", "A0001", "wa", "done")
	code, data = doReq(t, cl, "POST", ts.URL+"/api/rejudge", map[string]any{})
	if code != http.StatusOK {
		t.Fatalf("batch rejudge = %d %s", code, data)
	}
	batch := decodeObj(t, data)
	if asFloat(batch["count"]) < 1 {
		t.Fatalf("batch=%v", batch)
	}
	sids := toStringSlice(batch["sids"])
	if len(sids) == 0 || sids[len(sids)-1] != "CCCCCCCCCCCCC1" {
		t.Fatalf("batch sids=%v", sids)
	}
	waitQueueIdle(t, j)
	code, data = doReq(t, cl, "GET", ts.URL+"/api/notifications?limit=10", nil)
	if code != http.StatusOK || !strings.Contains(string(data), "批量重判已开始") {
		t.Fatalf("notifications = %d %s", code, data)
	}
}

func TestJudgeAPIRun(t *testing.T) {
	ts, st, j := newJudgeTestAPI(t)
	cl := newClient(t)
	loginTestUser(t, cl, ts.URL)

	code, data := doReq(t, cl, "POST", ts.URL+"/api/run", map[string]any{"lang": "nope", "std": "x", "code": "x"})
	if code != http.StatusBadRequest || !strings.Contains(string(data), "不支持的语言") {
		t.Fatalf("run bad lang = %d %s", code, data)
	}
	code, data = doReq(t, cl, "POST", ts.URL+"/api/run", map[string]any{"lang": "cpp", "std": "bad", "code": "x"})
	if code != http.StatusBadRequest || !strings.Contains(string(data), "不支持的编译标准") {
		t.Fatalf("run bad std = %d %s", code, data)
	}
	code, data = doReq(t, cl, "POST", ts.URL+"/api/run", map[string]any{"lang": "cpp", "std": "gnu++17", "code": ""})
	if code != http.StatusBadRequest || !strings.Contains(string(data), "代码不能为空") {
		t.Fatalf("run empty code = %d %s", code, data)
	}
	code, data = doReq(t, cl, "POST", ts.URL+"/api/run", map[string]any{"lang": "cpp", "std": "gnu++17", "code": "int main(){}", "problemId": "NO_SUCH"})
	if code != http.StatusBadRequest || !strings.Contains(string(data), "题目不存在") {
		t.Fatalf("run missing problem = %d %s", code, data)
	}
	addProblemForTest(t, st, map[string]any{"id": "P9002", "title": "no samples", "samples": []any{}})
	code, data = doReq(t, cl, "POST", ts.URL+"/api/run", map[string]any{"lang": "cpp", "std": "gnu++17", "code": "int main(){}", "problemId": "P9002"})
	if code != http.StatusBadRequest || !strings.Contains(string(data), "没有可运行的样例，请输入自定义输入") {
		t.Fatalf("run no samples = %d %s", code, data)
	}
	code, data = doReq(t, cl, "POST", ts.URL+"/api/run", map[string]any{"lang": "cpp", "std": "gnu++17", "code": "int main(){}", "input": "1 2\n"})
	if code != http.StatusOK {
		t.Fatalf("run custom = %d %s", code, data)
	}
	res := decodeObj(t, data)
	if res["ok"] != false || asStr(res["compileError"]) == "" {
		t.Fatalf("run result=%v", res)
	}
	if _, ok := res["cases"]; !ok {
		t.Fatalf("run cases missing: %v", res)
	}
	waitQueueIdle(t, j)
}

func asStr(v any) string {
	s, _ := v.(string)
	return s
}

func asFloat(v any) float64 {
	switch x := v.(type) {
	case float64:
		return x
	case json.Number:
		f, _ := x.Float64()
		return f
	}
	return 0
}
