// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package server

import (
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
	"time"
)

func testAssets() fstest.MapFS {
	return fstest.MapFS{
		"index.html": &fstest.MapFile{Data: []byte("<!doctype html><title>OJqACM</title>")},
		"app.js":     &fstest.MapFile{Data: []byte("console.log('ok')")},
		"font.woff2": &fstest.MapFile{Data: []byte("wOF2")},
	}
}

func TestPing(t *testing.T) {
	h := NewHandler(testAssets(), 28500, nil, nil)
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/api/ping", nil)
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}
	var body map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("bad json: %v", err)
	}
	if body["ok"] != true || body["name"] != "OJqACM" || body["version"] != Version {
		t.Fatalf("unexpected body: %v", body)
	}
	if port, ok := body["port"].(float64); !ok || int(port) != 28500 {
		t.Fatalf("unexpected port: %v", body["port"])
	}
}

func TestStaticAndNotFound(t *testing.T) {
	h := NewHandler(testAssets(), 28500, nil, nil)

	cases := []struct {
		path        string
		wantStatus  int
		wantContain string
		wantType    string
	}{
		{"/", http.StatusOK, "OJqACM", "text/html; charset=utf-8"},
		{"/app.js", http.StatusOK, "console.log", "text/javascript; charset=utf-8"},
		{"/font.woff2", http.StatusOK, "wOF2", "font/woff2"},
		{"/missing.js", http.StatusNotFound, "", ""},
	}
	for _, c := range cases {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, c.path, nil))
		if rec.Code != c.wantStatus {
			t.Errorf("%s status = %d, want %d", c.path, rec.Code, c.wantStatus)
			continue
		}
		if c.wantContain != "" && !strings.Contains(rec.Body.String(), c.wantContain) {
			t.Errorf("%s body = %q, want contain %q", c.path, rec.Body.String(), c.wantContain)
		}
		if c.wantType != "" && rec.Header().Get("Content-Type") != c.wantType {
			t.Errorf("%s Content-Type = %q, want %q", c.path, rec.Header().Get("Content-Type"), c.wantType)
		}
	}
}

func TestRedirectHandlerServesBootstrap(t *testing.T) {
	h := &Handle{port: 28500}
	handler := h.RedirectHandler()
	for _, p := range []string{"/", "/index.html"} {
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, p, nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("%s status = %d, want 200", p, rec.Code)
		}
		if ct := rec.Header().Get("Content-Type"); ct != "text/html; charset=utf-8" {
			t.Fatalf("%s Content-Type = %q", p, ct)
		}
		body := rec.Body.String()
		if !strings.Contains(body, "http://127.0.0.1:28500/") {
			t.Fatalf("%s bootstrap target missing: %q", p, body)
		}
		if !strings.Contains(body, "location.replace") {
			t.Fatalf("%s bootstrap script missing: %q", p, body)
		}
	}
}

func TestRedirectHandlerAssetsUse302(t *testing.T) {
	h := &Handle{port: 28500}
	rec := httptest.NewRecorder()
	h.RedirectHandler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/app.js", nil))
	if rec.Code != http.StatusFound {
		t.Fatalf("status = %d, want 302", rec.Code)
	}
	if loc := rec.Header().Get("Location"); loc != "http://127.0.0.1:28500/" {
		t.Fatalf("Location = %q", loc)
	}
}

func TestUnimplementedAPI(t *testing.T) {
	h := NewHandler(testAssets(), 28500, nil, nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/problems", nil))
	if rec.Code != http.StatusNotImplemented {
		t.Fatalf("status = %d, want 501", rec.Code)
	}
	var body map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("bad json: %v", err)
	}
	if body["ok"] != false {
		t.Fatalf("ok = %v, want false", body["ok"])
	}
}

func TestStartReadyShutdown(t *testing.T) {
	srv, err := Start(Options{Assets: testAssets(), PreferredPort: 0})
	if err != nil {
		t.Fatalf("Start: %v", err)
	}
	if srv.Port() <= 0 {
		t.Fatalf("unexpected port %d", srv.Port())
	}
	if err := WaitReady(srv.Port(), 3*time.Second); err != nil {
		t.Fatalf("WaitReady: %v", err)
	}
	resp, err := http.Get(srv.URL())
	if err != nil {
		t.Fatalf("GET /: %v", err)
	}
	data, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK || !strings.Contains(string(data), "OJqACM") {
		t.Fatalf("GET / => %d %q", resp.StatusCode, string(data))
	}
	srv.Shutdown()
	// 再次 Shutdown 应幂等
	srv.Shutdown()
	if _, err := http.Get(srv.URL()); err == nil {
		t.Fatalf("服务关闭后仍可访问")
	}
}

func TestStartFallsBackWhenPreferredPortBusy(t *testing.T) {
	busy, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("占用端口失败: %v", err)
	}
	defer busy.Close()
	busyPort := busy.Addr().(*net.TCPAddr).Port

	srv, err := Start(Options{Assets: testAssets(), PreferredPort: busyPort})
	if err != nil {
		t.Fatalf("Start: %v", err)
	}
	defer srv.Shutdown()
	if srv.Port() == busyPort {
		t.Fatalf("占用端口 %d 仍被复用", busyPort)
	}
	if srv.Port() <= 0 {
		t.Fatalf("未取得回退端口")
	}
	if err := WaitReady(srv.Port(), 3*time.Second); err != nil {
		t.Fatalf("WaitReady: %v", err)
	}
}

func TestStartStrictPortFailsWhenPreferredPortBusy(t *testing.T) {
	busy, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("占用端口失败: %v", err)
	}
	defer busy.Close()
	busyPort := busy.Addr().(*net.TCPAddr).Port

	if _, err := Start(Options{Assets: testAssets(), PreferredPort: busyPort, StrictPort: true}); err == nil {
		t.Fatalf("StrictPort 为 true 时占用端口 %d 仍启动成功", busyPort)
	}
}
