// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package api

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"ojqacm/desktop/internal/store"
	"ojqacm/desktop/internal/users"
)

func loginAs(t *testing.T, ts *httptest.Server, name, password string) *http.Client {
	t.Helper()
	c := newClient(t)
	code, data := doReq(t, c, "POST", ts.URL+"/api/auth/login", map[string]any{"name": name, "password": password})
	if code != http.StatusOK {
		t.Fatalf("login %s = %d %s", name, code, data)
	}
	return c
}

func doResp(t *testing.T, c *http.Client, method, url string, payload any) (*http.Response, []byte) {
	t.Helper()
	var body io.Reader
	if payload != nil {
		b, _ := json.Marshal(payload)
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
	return resp, data
}

func TestM3ProblemsWriteExportImport(t *testing.T) {
	ts, st, _ := newTestAPI(t)
	c := loginAs(t, ts, "user", "user")

	code, data := doReq(t, c, "POST", ts.URL+"/api/problems", map[string]any{
		"title": "M3 临时题", "description": "desc", "tags": []any{"A", " B ", ""},
		"tests":   []any{map[string]any{"input": "1", "output": "1", "points": 10}},
		"samples": []any{map[string]any{"input": "1", "output": "1"}},
	})
	if code != http.StatusCreated {
		t.Fatalf("create problem = %d %s", code, data)
	}
	obj := decodeObj(t, data)
	problem := obj["problem"].(map[string]any)
	id := problem["id"].(string)
	if id == "" || problem["source"] != "本地题库" || problem["timeLimit"].(float64) != 1000 {
		t.Fatalf("created problem = %v", problem)
	}
	if len(problem["tags"].([]any)) != 2 {
		t.Fatalf("tags = %v", problem["tags"])
	}

	code, data = doReq(t, c, "PUT", ts.URL+"/api/problems/"+id, map[string]any{"title": "M3 改名", "timeLimit": 2500})
	if code != http.StatusOK || !strings.Contains(string(data), "M3 改名") {
		t.Fatalf("update problem = %d %s", code, data)
	}
	code, data = doReq(t, c, "GET", ts.URL+"/api/problems/"+id, nil)
	if code != http.StatusOK || !strings.Contains(string(data), `"timeLimit":2500`) {
		t.Fatalf("get updated = %d %s", code, data)
	}

	// 导出单题 zip
	resp, zipData := doResp(t, c, "GET", ts.URL+"/api/problems/"+id+"/export", nil)
	if resp.StatusCode != http.StatusOK || resp.Header.Get("Content-Type") != "application/zip" || !bytes.HasPrefix(zipData, []byte("PK")) {
		t.Fatalf("problem export = %d %s len=%d", resp.StatusCode, resp.Header.Get("Content-Type"), len(zipData))
	}
	// 删除后用 keepId 回导
	code, _ = doReq(t, c, "DELETE", ts.URL+"/api/problems/"+id, nil)
	if code != http.StatusOK {
		t.Fatalf("delete problem = %d", code)
	}
	code, _ = doReq(t, c, "GET", ts.URL+"/api/problems/"+id, nil)
	if code != http.StatusNotFound {
		t.Fatalf("get deleted = %d", code)
	}
	code, data = doReq(t, c, "POST", ts.URL+"/api/problems/import", map[string]any{
		"data": base64.StdEncoding.EncodeToString(zipData), "keepId": true,
	})
	if code != http.StatusOK {
		t.Fatalf("import pack = %d %s", code, data)
	}
	imp := decodeObj(t, data)
	if created, _ := imp["created"].([]any); len(created) != 1 {
		t.Fatalf("import created = %v", imp)
	}
	found := false
	st.View(func(state *store.State) {
		found = state.GetProblem(id) != nil
	})
	if !found {
		t.Fatalf("problem %s not restored", id)
	}

	// 多题导出与题面包
	respAll, zipAll := doResp(t, c, "POST", ts.URL+"/api/problems/export", map[string]any{"ids": []any{id}})
	if respAll.StatusCode != http.StatusOK || !bytes.HasPrefix(zipAll, []byte("PK")) {
		t.Fatalf("problems export = %d len=%d", respAll.StatusCode, len(zipAll))
	}
	resp, stmtZip := doResp(t, c, "POST", ts.URL+"/api/problems/statements", map[string]any{"ids": []any{id}})
	if resp.StatusCode != http.StatusOK || !bytes.HasPrefix(stmtZip, []byte("PK")) {
		t.Fatalf("statements export = %d", resp.StatusCode)
	}

	// 校验失败与未授权
	code, _ = doReq(t, newClient(t), "POST", ts.URL+"/api/problems", map[string]any{"title": "x"})
	if code != http.StatusUnauthorized {
		t.Fatalf("guest create = %d", code)
	}
	code, _ = doReq(t, c, "POST", ts.URL+"/api/problems", map[string]any{"title": "  "})
	if code != http.StatusBadRequest {
		t.Fatalf("empty title = %d", code)
	}
}

func TestM3ListsVirtualClarifyProfileCookies(t *testing.T) {
	ts, _, _ := newTestAPI(t)
	c := loginAs(t, ts, "user", "user")

	code, data := doReq(t, c, "POST", ts.URL+"/api/problems", map[string]any{"title": "M3 题单题"})
	if code != http.StatusCreated {
		t.Fatalf("create problem = %d %s", code, data)
	}
	pid := decodeObj(t, data)["problem"].(map[string]any)["id"].(string)

	code, data = doReq(t, c, "POST", ts.URL+"/api/lists", map[string]any{
		"name": "M3 题单", "mode": "exam", "scoring": "points", "problemIds": []any{pid, "NOTEXIST"}, "freezeMinutes": 30,
		"tags": []any{"洛谷", "牛客"},
	})
	if code != http.StatusCreated {
		t.Fatalf("create list = %d %s", code, data)
	}
	list := decodeObj(t, data)["list"].(map[string]any)
	lid := list["id"].(string)
	if len(list["problemIds"].([]any)) != 1 || list["problemIds"].([]any)[0] != pid {
		t.Fatalf("list problemIds = %v", list["problemIds"])
	}
	if tags, _ := list["tags"].([]any); len(tags) != 2 || tags[0] != "洛谷" || tags[1] != "牛客" {
		t.Fatalf("list tags = %v", list["tags"])
	}

	code, data = doReq(t, c, "PUT", ts.URL+"/api/lists/"+lid, map[string]any{"name": "M3 改名题单", "mode": "free"})
	if code != http.StatusOK || !strings.Contains(string(data), "M3 改名题单") {
		t.Fatalf("update list = %d %s", code, data)
	}

	// 虚拟参赛
	code, data = doReq(t, c, "POST", ts.URL+"/api/lists/"+lid+"/virtual", map[string]any{"minutes": 30})
	if code != http.StatusOK || !strings.Contains(string(data), `"minutes":30`) {
		t.Fatalf("virtual post = %d %s", code, data)
	}
	code, _ = doReq(t, c, "POST", ts.URL+"/api/lists/"+lid+"/virtual", map[string]any{"minutes": 0})
	if code != http.StatusBadRequest {
		t.Fatalf("virtual invalid = %d", code)
	}
	code, data = doReq(t, c, "DELETE", ts.URL+"/api/lists/"+lid+"/virtual", nil)
	if code != http.StatusOK {
		t.Fatalf("virtual delete = %d %s", code, data)
	}

	// 澄清与公告
	code, data = doReq(t, c, "POST", ts.URL+"/api/lists/"+lid+"/clarifications", map[string]any{"question": "样例有问题吗？"})
	if code != http.StatusCreated {
		t.Fatalf("ask = %d %s", code, data)
	}
	qid := decodeObj(t, data)["item"].(map[string]any)["id"].(string)
	code, data = doReq(t, c, "POST", ts.URL+"/api/clarifications/answer", map[string]any{"id": qid, "answer": "没有问题", "isPublic": true})
	if code != http.StatusOK || !strings.Contains(string(data), "没有问题") {
		t.Fatalf("answer = %d %s", code, data)
	}
	code, data = doReq(t, c, "GET", ts.URL+"/api/lists/"+lid+"/clarifications", nil)
	if code != http.StatusOK || !strings.Contains(string(data), "没有问题") {
		t.Fatalf("clarify list = %d %s", code, data)
	}
	code, data = doReq(t, c, "POST", ts.URL+"/api/lists/"+lid+"/announce", map[string]any{"title": "比赛公告", "body": "准时开始"})
	if code != http.StatusCreated {
		t.Fatalf("announce = %d %s", code, data)
	}
	code, data = doReq(t, c, "GET", ts.URL+"/api/notifications", nil)
	if code != http.StatusOK || !strings.Contains(string(data), "你的提问已回复") {
		t.Fatalf("notifications = %d %s", code, data)
	}

	// 题单导出
	resp, exp := doResp(t, c, "GET", ts.URL+"/api/lists/"+lid+"/export", nil)
	if resp.StatusCode != http.StatusOK || resp.Header.Get("Content-Type") != "application/json; charset=utf-8" {
		t.Fatalf("list export = %d %s %s", resp.StatusCode, resp.Header.Get("Content-Type"), exp)
	}
	expObj := decodeObj(t, exp)
	if _, ok := expObj["users"].(map[string]any); !ok {
		t.Fatalf("list export users = %v", expObj)
	}

	// 个人数据导出/导入
	code, data = doReq(t, c, "GET", ts.URL+"/api/profile/export", nil)
	if code != http.StatusOK {
		t.Fatalf("profile export = %d %s", code, data)
	}
	profile := decodeObj(t, data)
	if profile["format"] != "ojqacm-profile" || profile["version"].(float64) != 1 {
		t.Fatalf("profile = %v", profile)
	}
	code, _ = doReq(t, c, "POST", ts.URL+"/api/auth/register", map[string]any{"name": "bob", "password": "pw"})
	if code != http.StatusCreated {
		t.Fatalf("register bob = %d", code)
	}
	cb := loginAs(t, ts, "bob", "pw")
	code, data = doReq(t, cb, "POST", ts.URL+"/api/profile/import", profile)
	if code != http.StatusOK {
		t.Fatalf("profile import = %d %s", code, data)
	}
	sum := decodeObj(t, data)["summary"].(map[string]any)
	if sum["listsCreated"].(float64) != 0 && sum["problemsReused"].(float64) < 0 {
		t.Fatalf("summary = %v", sum)
	}
	code, data = doReq(t, cb, "GET", ts.URL+"/api/profile/export", nil)
	if code != http.StatusOK || !strings.Contains(string(data), "bob") {
		t.Fatalf("bob profile export = %d %s", code, data)
	}
	code, _ = doReq(t, cb, "POST", ts.URL+"/api/profile/import", map[string]any{"format": "bad"})
	if code != http.StatusBadRequest {
		t.Fatalf("bad profile import = %d", code)
	}

	// Cookie 存储
	code, data = doReq(t, c, "PUT", ts.URL+"/api/cookies", map[string]any{"site": "pintia", "cookie": "a=1; b=2"})
	if code != http.StatusOK {
		t.Fatalf("cookie put = %d %s", code, data)
	}
	code, data = doReq(t, c, "GET", ts.URL+"/api/cookies", nil)
	if code != http.StatusOK || !strings.Contains(string(data), `"saved":true`) || !strings.Contains(string(data), "a=1; b=2") {
		t.Fatalf("cookie get = %d %s", code, data)
	}
	code, _ = doReq(t, c, "PUT", ts.URL+"/api/cookies", map[string]any{"site": "bad", "cookie": "x=1"})
	if code != http.StatusBadRequest {
		t.Fatalf("bad site = %d", code)
	}
	code, _ = doReq(t, c, "PUT", ts.URL+"/api/cookies", map[string]any{"site": "pintia", "cookie": "  "})
	if code != http.StatusBadRequest {
		t.Fatalf("empty cookie = %d", code)
	}
}

func TestM3AIConfigAndMockChat(t *testing.T) {
	mock := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/chat/completions" {
			http.NotFound(w, r)
			return
		}
		if r.Header.Get("Authorization") != "Bearer sk-test-12345678" {
			w.WriteHeader(http.StatusUnauthorized)
			_, _ = w.Write([]byte(`{"error":{"message":"bad key"}}`))
			return
		}
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		_ = json.NewEncoder(w).Encode(map[string]any{
			"choices": []any{map[string]any{"message": map[string]any{"content": "OK"}}},
		})
	}))
	defer mock.Close()
	t.Setenv("OJ_AI_MASTER_KEY", "unit-test-master-key")

	ts, st, _ := newTestAPI(t)
	c := loginAs(t, ts, "user", "user")

	code, data := doReq(t, c, "GET", ts.URL+"/api/ai/config", nil)
	if code != http.StatusOK {
		t.Fatalf("ai config get = %d %s", code, data)
	}
	cfg := decodeObj(t, data)
	if cfg["allowed"] != true || len(cfg["providers"].([]any)) != 6 || len(cfg["directions"].([]any)) != 10 {
		t.Fatalf("ai config = %v", cfg)
	}

	code, data = doReq(t, c, "PUT", ts.URL+"/api/ai/config", map[string]any{
		"provider": "deepseek", "baseUrl": mock.URL + "/v1", "temperature": 0.7, "apiKey": "sk-test-12345678",
	})
	if code != http.StatusOK {
		t.Fatalf("ai config put = %d %s", code, data)
	}
	putCfg := decodeObj(t, data)["config"].(map[string]any)
	if putCfg["hasKey"] != true || putCfg["keyHint"] != "****5678" || putCfg["temperature"].(float64) != 0.7 {
		t.Fatalf("ai config saved = %v", putCfg)
	}
	// 密文不得明文存储
	usersFile := filepath.Join(st.DataDir(), "users.json")
	rawUsers, _ := os.ReadFile(usersFile)
	if strings.Contains(string(rawUsers), "sk-test-12345678") {
		t.Fatalf("api key stored in plaintext")
	}

	code, data = doReq(t, c, "POST", ts.URL+"/api/ai/test", map[string]any{})
	if code != http.StatusOK || !strings.Contains(string(data), `"reply":"OK"`) {
		t.Fatalf("ai test = %d %s", code, data)
	}

	code, _ = doReq(t, c, "PUT", ts.URL+"/api/ai/config", map[string]any{"clearKey": true})
	if code != http.StatusOK {
		t.Fatalf("clear key = %d", code)
	}
	code, data = doReq(t, c, "POST", ts.URL+"/api/ai/test", map[string]any{})
	if code != http.StatusBadRequest || !strings.Contains(string(data), "尚未保存 API Key") {
		t.Fatalf("ai test no key = %d %s", code, data)
	}

	// 普通用户无权限
	code, _ = doReq(t, c, "POST", ts.URL+"/api/auth/register", map[string]any{"name": "bob", "password": "pw"})
	if code != http.StatusCreated {
		t.Fatalf("register bob = %d", code)
	}
	cb := loginAs(t, ts, "bob", "pw")
	code, data = doReq(t, cb, "PUT", ts.URL+"/api/ai/config", map[string]any{"provider": "deepseek"})
	if code != http.StatusForbidden {
		t.Fatalf("bob ai config = %d %s", code, data)
	}
	code, data = doReq(t, cb, "GET", ts.URL+"/api/ai/config", nil)
	if code != http.StatusOK || decodeObj(t, data)["allowed"] != false {
		t.Fatalf("bob ai config get = %d %s", code, data)
	}
}

func TestM3AISecretCompatibleAndValidation(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("OJ_AI_MASTER_KEY", "compat-key")
	st, err := store.Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	um := users.New(st)
	h := New(Deps{Store: st, Users: um})
	rec := h.aiEncryptSecret("sk-abcdefgh")
	if rec["v"].(int) != 1 || rec["data"] == "" || rec["tag"] == "" {
		t.Fatalf("encrypt = %v", rec)
	}
	if got := h.aiDecryptSecret(rec); got != "sk-abcdefgh" {
		t.Fatalf("decrypt = %q", got)
	}
	if got := h.aiDecryptSecret(map[string]any{"v": 1, "salt": "x"}); got != "" {
		t.Fatalf("bad decrypt = %q", got)
	}
}

func TestM3ImportExternalSetAcceptsMapSlice(t *testing.T) {
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	um := users.New(st)
	if err := um.EnsureSeed(); err != nil {
		t.Fatal(err)
	}
	set := map[string]any{
		"site":  "pintia",
		"title": "PTA 题单",
		"problems": []map[string]any{
			{
				"title":      "PTA 测试题",
				"origin":     "pintia",
				"externalId": "PTA:2134064445061156864:7-1",
				"officialId": "7-1",
				"tier":       "gold",
				"ptaScore":   float64(10),
				"samples":    []any{map[string]any{"input": "1", "output": "1"}},
				"tests":      []any{map[string]any{"input": "1", "output": "1", "points": 10}},
			},
		},
	}
	var res map[string]any
	var info map[string]string
	err = st.Update(func(state *store.State) error {
		var ierr error
		res, info, ierr = importExternalSetM3(state, set, "user")
		return ierr
	})
	if err != nil {
		t.Fatalf("import external set: %v", err)
	}
	if len(res["created"].([]any)) != 1 || info["title"] == "" {
		t.Fatalf("import result = %v info=%v", res, info)
	}
	list := res["list"].(map[string]any)
	if ids, _ := list["problemIds"].([]any); len(ids) != 1 {
		t.Fatalf("list problemIds = %v", list["problemIds"])
	}
	var problem map[string]any
	st.View(func(state *store.State) {
		problem = state.GetProblem(list["problemIds"].([]any)[0].(string))
	})
	if problem == nil || strVal(problem, "externalId") != "PTA:2134064445061156864:7-1" {
		t.Fatalf("imported problem = %v", problem)
	}
	var res2 map[string]any
	err = st.Update(func(state *store.State) error {
		var ierr error
		res2, _, ierr = importExternalSetM3(state, set, "user")
		return ierr
	})
	if err != nil {
		t.Fatalf("second import: %v", err)
	}
	if len(res2["created"].([]any)) != 0 || len(res2["reused"].([]any)) != 1 {
		t.Fatalf("second import result = %v", res2)
	}
	if tags, _ := list["tags"].([]any); len(tags) != 1 || tags[0] != "拼题A" {
		t.Fatalf("import list tags = %v", list["tags"])
	}
	if tags, _ := problem["tags"].([]any); !hasTagM3(tags, "拼题A") {
		t.Fatalf("import problem tags = %v", problem["tags"])
	}
}

func TestM3ImportExternalSetLuoguTag(t *testing.T) {
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	um := users.New(st)
	if err := um.EnsureSeed(); err != nil {
		t.Fatal(err)
	}
	set := map[string]any{
		"site":  "luogu",
		"title": "洛谷题单",
		"problems": []map[string]any{
			{"title": "洛谷测试题", "origin": "luogu", "externalId": "L1", "officialId": "P1000"},
		},
	}
	var res map[string]any
	err = st.Update(func(state *store.State) error {
		var ierr error
		res, _, ierr = importExternalSetM3(state, set, "user")
		return ierr
	})
	if err != nil {
		t.Fatalf("import luogu: %v", err)
	}
	list := res["list"].(map[string]any)
	if tags, _ := list["tags"].([]any); len(tags) != 1 || tags[0] != "洛谷" {
		t.Fatalf("luogu list tags = %v", list["tags"])
	}
	var imported map[string]any
	st.View(func(state *store.State) {
		imported = state.GetProblem("P1000")
	})
	if imported == nil {
		t.Fatalf("luogu problem not found: %v", res)
	}
	if tags, _ := imported["tags"].([]any); !hasTagM3(tags, "洛谷") {
		t.Fatalf("luogu problem tags = %v", imported["tags"])
	}
}
