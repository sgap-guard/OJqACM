// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package api

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"ojqacm/desktop/internal/store"
)

func TestProblemsListCacheAndInvalidation(t *testing.T) {
	ts, st, _ := newTestAPI(t)
	guest := newClient(t)

	code, body1 := doReq(t, guest, "GET", ts.URL+"/api/problems", nil)
	if code != http.StatusOK {
		t.Fatalf("GET /api/problems = %d %s", code, body1)
	}
	var list []map[string]any
	if err := json.Unmarshal(body1, &list); err != nil || len(list) == 0 {
		t.Fatalf("decode problems: %v len=%d", err, len(list))
	}
	if _, hasTests := list[0]["tests"]; hasTests {
		t.Fatal("guest problems should not include tests")
	}
	// 第二次命中缓存，响应逐字节一致
	code2, body2 := doReq(t, guest, "GET", ts.URL+"/api/problems", nil)
	if code2 != http.StatusOK || string(body1) != string(body2) {
		t.Fatalf("cached response mismatch: code=%d equal=%v", code2, string(body1) == string(body2))
	}

	// Update 后缓存必须失效：修改标题后能立即读到新标题
	id := strVal(list[0], "id")
	if err := st.Update(func(s *store.State) error {
		for _, p := range s.Problems {
			if strVal(p, "id") == id {
				p["title"] = "新标题-缓存失效验证"
			}
		}
		return nil
	}); err != nil {
		t.Fatalf("update: %v", err)
	}
	code3, body3 := doReq(t, guest, "GET", ts.URL+"/api/problems", nil)
	if code3 != http.StatusOK || !strings.Contains(string(body3), "新标题-缓存失效验证") {
		t.Fatalf("cache not invalidated: code=%d contains=%v", code3, strings.Contains(string(body3), "新标题-缓存失效验证"))
	}

	// 登录后（含 tests）与游客响应应分别缓存、互不串用
	user := newClient(t)
	codeL, _ := doReq(t, user, "POST", ts.URL+"/api/auth/login", map[string]any{"name": "user", "password": "user"})
	if codeL != http.StatusOK {
		t.Fatalf("login = %d", codeL)
	}
	code4, body4 := doReq(t, user, "GET", ts.URL+"/api/problems", nil)
	if code4 != http.StatusOK {
		t.Fatalf("user GET /api/problems = %d", code4)
	}
	var listUser []map[string]any
	if err := json.Unmarshal(body4, &listUser); err != nil || len(listUser) == 0 {
		t.Fatalf("decode user problems: %v len=%d", err, len(listUser))
	}
	if _, hasTests := listUser[0]["tests"]; !hasTests {
		t.Fatal("logged-in problems should include tests")
	}
}
