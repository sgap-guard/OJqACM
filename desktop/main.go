// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package main

import (
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/windows"

	"ojqacm/desktop/internal/api"
	"ojqacm/desktop/internal/envdetect"
	"ojqacm/desktop/internal/extsvc"
	"ojqacm/desktop/internal/judge"
	"ojqacm/desktop/internal/server"
	"ojqacm/desktop/internal/store"
	"ojqacm/desktop/internal/users"
	"ojqacm/desktop/internal/ws"
)

func main() {
	publicFS, err := fs.Sub(webAssets, "web/public")
	if err != nil {
		log.Fatalf("读取嵌入的前端资源失败: %v", err)
	}

	dataDir, err := resolveDataDir()
	if err != nil {
		log.Fatalf("确定数据目录失败: %v", err)
	}
	st, err := store.Open(dataDir)
	if err != nil {
		log.Fatalf("初始化数据存储失败: %v", err)
	}
	if extsvc.CleanLegacyPTAProblems(st) {
		log.Printf("[store] 已清理旧 PTA 题面中的 <br> 与重复样例段")
	}
	userMgr := users.New(st)
	if err := userMgr.EnsureSeed(); err != nil {
		log.Fatalf("初始化默认账号失败: %v", err)
	}
	detector := envdetect.New(st)
	hub := ws.NewHub()
	hub.StartHeartbeat()
	judgeEngine := judge.New(st, judge.Options{
		Logger:  log.Default(),
		Hub:     hub,
		EnvFunc: func() map[string]any { return detector.Detect(false) },
		Notify: func(user, typ, title, body, link string) {
			api.PushNotify(st, user, typ, title, body, link)
		},
	})
	// 后台预热：先编译器探测（登录后首屏依赖 /api/env），完成后再探测沙箱（设置页依赖 /api/sandbox）；
	// 两者串行，避免启动时并发争抢 CPU/WSL 资源把首屏与设置页拖慢。
	go func() {
		detector.Detect(false)
		judgeEngine.SandboxState()
	}()
	apiHandler := api.New(api.Deps{Store: st, Users: userMgr, Env: detector, Judge: judgeEngine, WS: hub})
	log.Printf("数据目录: %s", dataDir)

	srv, err := server.Start(server.Options{
		Assets:        publicFS,
		PreferredPort: preferredPort(),
		StrictPort:    true,
		AccessLog:     os.Getenv("OJQ_ACCESS_LOG"),
		API:           apiHandler,
		WS:            hub,
	})
	if err != nil {
		log.Fatalf("启动内嵌服务失败: %v", err)
	}
	defer srv.Shutdown()

	if err := server.WaitReady(srv.Port(), 5*time.Second); err != nil {
		log.Fatalf("内嵌服务就绪探测失败: %v", err)
	}

	app := &App{srv: srv, judge: judgeEngine, hub: hub}
	err = wails.Run(&options.App{
		Title:     "OJqACM",
		Width:     1280,
		Height:    860,
		MinWidth:  900,
		MinHeight: 600,
		// 窗口默认加载 Wails 资源协议（http://wails.localhost/），AssetServer 的 Handler
		// 一律 302 到内嵌 HTTP 服务 http://127.0.0.1:<port>/，让前端运行在标准同源 origin 下，
		// fetch / Cookie / WebSocket 语义与浏览器版完全一致。WebView2 对非 wails.localhost
		// 的请求直接放行（见 Wails internal/frontend/desktop/windows/processRequest）。
		AssetServer: &assetserver.Options{
			Handler: srv.RedirectHandler(),
		},
		OnStartup:     app.startup,
		OnShutdown:    app.shutdown,
		OnBeforeClose: app.beforeClose,
		Windows: &windows.Options{
			WebviewUserDataPath: webviewDataDir(),
		},
		SingleInstanceLock: &options.SingleInstanceLock{
			UniqueId: "com.sgap.ojqacm",
		},
	})
	if err != nil {
		log.Printf("桌面窗口运行失败: %v", err)
	}
}

// webviewDataDir 指定 WebView2 用户数据目录（默认 %APPDATA%\\OJqACM\\webview）。
func webviewDataDir() string {
	if v := strings.TrimSpace(os.Getenv("OJQ_WEBVIEW_DATA")); v != "" {
		return v
	}
	base, err := os.UserConfigDir()
	if err != nil {
		return ""
	}
	return filepath.Join(base, "OJqACM", "webview")
}

func resolveDataDir() (string, error) {
	if v := strings.TrimSpace(os.Getenv("OJQ_DATA_DIR")); v != "" {
		return v, nil
	}
	base, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(base, "OJqACM", "data"), nil
}

func preferredPort() int {
	if v := strings.TrimSpace(os.Getenv("OJQ_PORT")); v != "" {
		if p, err := strconv.Atoi(v); err == nil && p > 0 && p < 65536 {
			return p
		}
	}
	return 28500
}
