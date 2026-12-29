// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package api

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"strings"
	"testing"

	"ojqacm/desktop/internal/store"
	"ojqacm/desktop/internal/users"
)

type fakeEnv struct {
	calls     int
	lastForce bool
}

func (f *fakeEnv) Detect(force bool) map[string]any {
	f.calls++
	f.lastForce = force
	return map[string]any{"platform": "win32", "compilers": map[string]any{}, "pathsConfigured": map[string]any{}}
}

func newTestAPI(t *testing.T) (*httptest.Server, *store.Store, *fakeEnv) {
	t.Helper()
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	um := users.New(st)
	if err := um.EnsureSeed(); err != nil {
		t.Fatalf("EnsureSeed: %v", err)
	}
	fe := &fakeEnv{}
	ts := httptest.NewServer(New(Deps{Store: st, Users: um, Env: fe}))
	t.Cleanup(ts.Close)
	return ts, st, fe
}

func newClient(t *testing.T) *http.Client {
	t.Helper()
	jar, _ := cookiejar.New(nil)
	return &http.Client{Jar: jar}
}

func doReq(t *testing.T, c *http.Client, method, url string, payload any) (int, []byte) {
	t.Helper()
	var body io.Reader
	if payload != nil {
		b, err := json.Marshal(payload)
		if err != nil {
			t.Fatalf("marshal: %v", err)
		}
		body = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, url, body)
	if err != nil {
		t.Fatalf("request: %v", err)
	}
	if payload != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := c.Do(req)
	if err != nil {
		t.Fatalf("%s %s: %v", method, url, err)
	}
	defer resp.Body.Close()
	data, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, data
}

func decodeObj(t *testing.T, data []byte) map[string]any {
	t.Helper()
	var m map[string]any
	if err := json.Unmarshal(data, &m); err != nil {
		t.Fatalf("decode object: %v (%s)", err, string(data))
	}
	return m
}

func TestM1AuthProblemsListsTemplates(t *testing.T) {
	ts, _, _ := newTestAPI(t)
	guest := newClient(t)

	code, data := doReq(t, guest, "GET", ts.URL+"/api/problems", nil)
	if code != http.StatusOK {
		t.Fatalf("guest GET /api/problems = %d %s", code, data)
	}
	var problems []map[string]any
	if err := json.Unmarshal(data, &problems); err != nil {
		t.Fatalf("decode problems: %v", err)
	}
	if len(problems) < 60 {
		t.Fatalf("guest problems = %d, want >= 60", len(problems))
	}
	if _, hasTests := problems[0]["tests"]; hasTests {
		t.Fatalf("guest problems should not include tests")
	}

	code, _ = doReq(t, guest, "GET", ts.URL+"/api/users", nil)
	if code != http.StatusUnauthorized {
		t.Fatalf("guest GET /api/users = %d, want 401", code)
	}

	code, data = doReq(t, guest, "POST", ts.URL+"/api/auth/login", map[string]any{"name": "user", "password": "user"})
	if code != http.StatusOK {
		t.Fatalf("login = %d %s", code, data)
	}
	code, data = doReq(t, guest, "GET", ts.URL+"/api/auth/me", nil)
	if code != http.StatusOK {
		t.Fatalf("me = %d %s", code, data)
	}
	me := decodeObj(t, data)
	userObj, _ := me["user"].(map[string]any)
	if userObj == nil || userObj["name"] != "user" || userObj["role"] != "admin" {
		t.Fatalf("me.user = %v", me["user"])
	}

	code, data = doReq(t, guest, "GET", ts.URL+"/api/problems", nil)
	if code != http.StatusOK {
		t.Fatalf("login GET /api/problems = %d", code)
	}
	if err := json.Unmarshal(data, &problems); err != nil {
		t.Fatalf("decode problems: %v", err)
	}
	if _, hasTests := problems[0]["tests"]; !hasTests {
		t.Fatalf("logged-in problems should include tests")
	}

	code, data = doReq(t, guest, "GET", ts.URL+"/api/problems/A0001", nil)
	if code != http.StatusOK || !strings.Contains(string(data), "Hello World") {
		t.Fatalf("problem A0001 = %d %s", code, data)
	}

	code, data = doReq(t, guest, "GET", ts.URL+"/api/lists", nil)
	if code != http.StatusOK {
		t.Fatalf("lists = %d", code)
	}
	var lists []map[string]any
	if err := json.Unmarshal(data, &lists); err != nil || len(lists) != 2 {
		t.Fatalf("lists decode/len = %v / %d", err, len(lists))
	}

	code, data = doReq(t, guest, "PUT", ts.URL+"/api/templates", map[string]any{"cpp": "int main(){}"})
	if code != http.StatusOK {
		t.Fatalf("PUT templates = %d %s", code, data)
	}
	tpl := decodeObj(t, data)
	if tpl["cpp"] != "int main(){}" {
		t.Fatalf("templates.cpp = %v", tpl["cpp"])
	}
}

func TestM1DraftsUploadsConfigNotificationsUsers(t *testing.T) {
	ts, st, fe := newTestAPI(t)
	c := newClient(t)
	code, data := doReq(t, c, "POST", ts.URL+"/api/auth/login", map[string]any{"name": "user", "password": "user"})
	if code != http.StatusOK {
		t.Fatalf("login = %d %s", code, data)
	}

	code, data = doReq(t, c, "GET", ts.URL+"/api/drafts?problemId=A0001&lang=cpp", nil)
	if code != http.StatusOK || strings.TrimSpace(string(data)) != "null" {
		t.Fatalf("GET empty draft = %d %q", code, data)
	}
	code, data = doReq(t, c, "PUT", ts.URL+"/api/drafts", map[string]any{"problemId": "A0001", "lang": "cpp", "code": "int main(){}"})
	if code != http.StatusOK {
		t.Fatalf("PUT draft = %d %s", code, data)
	}
	code, data = doReq(t, c, "GET", ts.URL+"/api/drafts?problemId=A0001&lang=cpp", nil)
	if code != http.StatusOK || !strings.Contains(string(data), "int main(){}") {
		t.Fatalf("GET draft = %d %s", code, data)
	}
	code, _ = doReq(t, c, "PUT", ts.URL+"/api/drafts", map[string]any{"problemId": "A0001", "lang": "nope", "code": "x"})
	if code != http.StatusBadRequest {
		t.Fatalf("PUT invalid draft lang = %d, want 400", code)
	}

	png := []byte("\x89PNG\r\n\x1a\nrest")
	payload := map[string]any{"name": "x.png", "data": "data:image/png;base64," + base64.StdEncoding.EncodeToString(png)}
	code, data = doReq(t, c, "POST", ts.URL+"/api/uploads", payload)
	if code != http.StatusCreated {
		t.Fatalf("POST uploads = %d %s", code, data)
	}
	up := decodeObj(t, data)
	url, _ := up["url"].(string)
	if !strings.HasPrefix(url, "/uploads/") || !strings.HasSuffix(url, ".png") {
		t.Fatalf("upload url = %v", up["url"])
	}
	resp, err := c.Get(ts.URL + url)
	if err != nil {
		t.Fatalf("GET upload: %v", err)
	}
	got, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK || !bytes.Equal(got, png) || resp.Header.Get("Content-Type") != "image/png" {
		t.Fatalf("GET upload => %d ct=%q body=%x", resp.StatusCode, resp.Header.Get("Content-Type"), got)
	}
	// 未登录也可访问上传图片
	guestResp, err := newClient(t).Get(ts.URL + url)
	if err != nil || guestResp.StatusCode != http.StatusOK {
		t.Fatalf("guest GET upload failed: %v", err)
	}
	guestResp.Body.Close()

	code, data = doReq(t, c, "PUT", ts.URL+"/api/config", map[string]any{"gcc": "/custom/gcc"})
	if code != http.StatusOK || !fe.lastForce {
		t.Fatalf("PUT config = %d force=%v %s", code, fe.lastForce, data)
	}
	st.View(func(st *store.State) {
		paths, _ := st.Config["paths"].(map[string]any)
		if paths == nil || paths["gcc"] != "/custom/gcc" {
			t.Fatalf("config paths = %v", st.Config["paths"])
		}
	})

	code, data = doReq(t, c, "POST", ts.URL+"/api/notifications/announce", map[string]any{"title": "测试公告", "body": "内容"})
	if code != http.StatusOK {
		t.Fatalf("announce = %d %s", code, data)
	}
	ann := decodeObj(t, data)
	nid, _ := ann["id"].(string)
	if nid == "" {
		t.Fatalf("announce id empty")
	}
	code, data = doReq(t, c, "GET", ts.URL+"/api/notifications", nil)
	if code != http.StatusOK || !strings.Contains(string(data), "测试公告") {
		t.Fatalf("notifications = %d %s", code, data)
	}
	code, data = doReq(t, c, "POST", ts.URL+"/api/notifications/read", map[string]any{"ids": []string{nid}})
	if code != http.StatusOK {
		t.Fatalf("notifications read = %d %s", code, data)
	}
	nres := decodeObj(t, data)
	if nres["changed"].(float64) < 1 {
		t.Fatalf("changed = %v", nres["changed"])
	}

	code, data = doReq(t, c, "POST", ts.URL+"/api/auth/register", map[string]any{"name": "alice", "password": "pw"})
	if code != http.StatusCreated {
		t.Fatalf("register = %d %s", code, data)
	}
	code, data = doReq(t, c, "POST", ts.URL+"/api/users/ai", map[string]any{"name": "alice", "allowed": true})
	if code != http.StatusOK {
		t.Fatalf("users/ai = %d %s", code, data)
	}
	u := decodeObj(t, data)
	alice, _ := u["user"].(map[string]any)
	if alice == nil || alice["aiAllowed"] != true {
		t.Fatalf("users/ai user = %v", u["user"])
	}

	// M2 起 /api/submit 已迁移（此处未注入判题器）；仍属未迁移写接口的题目 POST 返回 501。
	code, data = doReq(t, c, "POST", ts.URL+"/api/submit", map[string]any{})
	if code != http.StatusServiceUnavailable {
		t.Fatalf("submit without judge = %d %s", code, data)
	}
	code, data = doReq(t, c, "POST", ts.URL+"/api/problems", map[string]any{"title": "x"})
	if code != http.StatusNotImplemented || !strings.Contains(string(data), "尚未") {
		t.Fatalf("deferred problems POST = %d %s", code, data)
	}
}
