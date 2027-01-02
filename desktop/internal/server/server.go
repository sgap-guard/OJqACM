// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

// Package server 实现 OJqACM 桌面端内嵌 HTTP 服务。
// M0 范围：静态资源（embed.FS）、GET /api/ping、其余 /api 返回 501。
package server

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"mime"
	"net"
	"net/http"
	"os"
	"path"
	"strings"
	"sync"
	"time"
)

// Version 与项目版本保持一致（README / server.js 的 v1.5.5-alpha1）。
const Version = "1.5.5-alpha1"

// Options 内嵌服务启动参数。
type Options struct {
	Assets        fs.FS
	PreferredPort int
	StrictPort    bool         // true：PreferredPort 被占用时直接报错，不退回随机端口
	AccessLog     string       // 可选：访问日志文件路径（排查/验证用）
	API           http.Handler // 可选：/api 与 /uploads 业务处理器（M1 起由 internal/api 提供）
	WS            http.Handler // 可选：WebSocket 升级处理器（任意路径，与 Node server.on('upgrade') 一致）
}

// Handle 内嵌服务句柄。
type Handle struct {
	port      int
	srv       *http.Server
	ln        net.Listener
	once      sync.Once
	done      chan struct{}
	logger    *log.Logger
	logCloser io.Closer
}

// Port 实际监听端口。
func (h *Handle) Port() int { return h.port }

// URL 本机访问地址。
func (h *Handle) URL() string { return fmt.Sprintf("http://127.0.0.1:%d/", h.port) }

// RedirectHandler 供 Wails AssetServer 使用。
// 根路径返回启动 HTML，避免 Linux WebKit 把 302 的默认响应体显示成 "Found" 链接页；
// 其余资源仍 302 到内嵌 HTTP 服务，保持前端在标准同源 origin 下运行。
func (h *Handle) RedirectHandler() http.Handler {
	target := h.URL()
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "" || r.URL.Path == "/" || r.URL.Path == "/index.html" {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Header().Set("Cache-Control", "no-store")
			fmt.Fprintf(w, `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta http-equiv="refresh" content="0;url=%s">
<title>OJqACM</title>
<style>html,body{margin:0;height:100%%;background:#1e1e1e;color:#ddd;font:14px system-ui,sans-serif}body{display:flex;align-items:center;justify-content:center}</style>
</head>
<body><p>正在启动 OJqACM…</p><script>location.replace(%q);</script></body>
</html>`, target, target)
			return
		}
		http.Redirect(w, r, target, http.StatusFound)
	})
}

// Start 在 127.0.0.1 上启动 HTTP 服务；默认优先 PreferredPort，被占用则退回系统分配端口。
func Start(opt Options) (*Handle, error) {
	if opt.Assets == nil {
		return nil, errors.New("未提供前端静态资源")
	}

	ln, err := listen(opt.PreferredPort, opt.StrictPort)
	if err != nil {
		return nil, err
	}
	port := ln.Addr().(*net.TCPAddr).Port

	var logger *log.Logger
	var closer io.Closer
	if opt.AccessLog != "" {
		if f, err := os.OpenFile(opt.AccessLog, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644); err == nil {
			logger = log.New(f, "", log.LstdFlags)
			closer = f
		}
	}
	if logger == nil {
		logger = log.New(io.Discard, "", 0)
	}

	handler := NewHandler(opt.Assets, port, logger, opt.API, opt.WS)
	srv := &http.Server{
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
	}

	h := &Handle{port: port, srv: srv, ln: ln, done: make(chan struct{}), logger: logger, logCloser: closer}
	go func() {
		defer close(h.done)
		if err := srv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			logger.Printf("[server] 服务异常退出: %v", err)
		}
	}()

	return h, nil
}

func listen(preferred int, strict bool) (net.Listener, error) {
	if preferred > 0 && preferred < 65536 {
		ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", preferred))
		if err == nil {
			return ln, nil
		}
		if strict {
			return nil, fmt.Errorf("绑定 127.0.0.1:%d 失败（桌面端固定端口，请先关闭占用该端口的旧 OJqACM 实例）: %w", preferred, err)
		}
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, fmt.Errorf("绑定 127.0.0.1 失败: %w", err)
	}
	return ln, nil
}

// Shutdown 优雅关闭服务（幂等）。
func (h *Handle) Shutdown() {
	h.once.Do(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_ = h.srv.Shutdown(ctx)
		select {
		case <-h.done:
		case <-time.After(3 * time.Second):
		}
		if h.logCloser != nil {
			_ = h.logCloser.Close()
		}
	})
}

// WaitReady 轮询 GET /api/ping 直到服务就绪或超时。
func WaitReady(port int, timeout time.Duration) error {
	url := fmt.Sprintf("http://127.0.0.1:%d/api/ping", port)
	client := &http.Client{Timeout: 500 * time.Millisecond}
	deadline := time.Now().Add(timeout)
	var lastErr error
	for time.Now().Before(deadline) {
		resp, err := client.Get(url)
		if err == nil {
			_, _ = io.Copy(io.Discard, resp.Body)
			_ = resp.Body.Close()
			if resp.StatusCode == http.StatusOK {
				return nil
			}
			lastErr = fmt.Errorf("状态码 %d", resp.StatusCode)
		} else {
			lastErr = err
		}
		time.Sleep(50 * time.Millisecond)
	}
	return fmt.Errorf("等待 %s 就绪超时: %v", url, lastErr)
}

type appState struct {
	assets fs.FS
	port   int
	logger *log.Logger
}

// NewHandler 组装路由：/api/ping、/api/* 501、其余为静态资源；WebSocket 升级由可选的 wsHandler 处理。
func NewHandler(assets fs.FS, port int, logger *log.Logger, api http.Handler, wsHandlers ...http.Handler) http.Handler {
	if logger == nil {
		logger = log.New(io.Discard, "", 0)
	}
	st := &appState{assets: assets, port: port, logger: logger}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/ping", st.handlePing)
	if api != nil {
		mux.Handle("/api/", api)
		mux.Handle("/uploads/", api)
	} else {
		mux.HandleFunc("/api/", st.handleAPINotImplemented)
	}
	mux.HandleFunc("/", st.handleStatic)

	var wsHandler http.Handler
	if len(wsHandlers) > 0 {
		wsHandler = wsHandlers[0]
	}

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if wsHandler != nil && strings.EqualFold(r.Header.Get("Upgrade"), "websocket") {
			wsHandler.ServeHTTP(w, r)
			return
		}
		rec := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
		mux.ServeHTTP(rec, r)
		st.logger.Printf("%s %s -> %d", r.Method, r.URL.RequestURI(), rec.status)
	})
}

func (st *appState) handlePing(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":      true,
		"name":    "OJqACM",
		"version": Version,
		"port":    st.port,
	})
}

func (st *appState) handleAPINotImplemented(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusNotImplemented, map[string]any{
		"ok":    false,
		"error": "M0 阶段尚未实现该接口",
		"path":  r.URL.Path,
	})
}

func (st *appState) handleStatic(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.Header().Set("Allow", "GET, HEAD")
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	rel := strings.TrimPrefix(path.Clean("/"+r.URL.Path), "/")
	if rel == "" || rel == "." {
		rel = "index.html"
	}
	if strings.Contains(rel, "..") || strings.Contains(rel, "\\") {
		http.Error(w, "bad path", http.StatusBadRequest)
		return
	}
	f, err := st.assets.Open(rel)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || info.IsDir() {
		http.NotFound(w, r)
		return
	}
	if ct := contentType(rel); ct != "" {
		w.Header().Set("Content-Type", ct)
	}
	seeker, ok := f.(io.ReadSeeker)
	if !ok {
		http.Error(w, "asset not seekable", http.StatusInternalServerError)
		return
	}
	http.ServeContent(w, r, info.Name(), info.ModTime(), seeker)
}

func contentType(name string) string {
	switch strings.ToLower(path.Ext(name)) {
	case ".html", ".htm":
		return "text/html; charset=utf-8"
	case ".js", ".mjs":
		return "text/javascript; charset=utf-8"
	case ".css":
		return "text/css; charset=utf-8"
	case ".json":
		return "application/json; charset=utf-8"
	case ".svg":
		return "image/svg+xml"
	case ".ico":
		return "image/x-icon"
	case ".woff2":
		return "font/woff2"
	case ".woff":
		return "font/woff"
	case ".ttf":
		return "font/ttf"
	case ".txt", ".md":
		return "text/plain; charset=utf-8"
	}
	if ct := mime.TypeByExtension(path.Ext(name)); ct != "" {
		return ct
	}
	return ""
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (r *statusRecorder) WriteHeader(code int) {
	r.status = code
	r.ResponseWriter.WriteHeader(code)
}
