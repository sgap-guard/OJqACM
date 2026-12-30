// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package main

import (
	"context"
	"log"
	"sync"
	"sync/atomic"

	"ojqacm/desktop/internal/judge"
	"ojqacm/desktop/internal/server"
	"ojqacm/desktop/internal/ws"
)

// App 持有桌面端生命周期内需要清理的资源（内嵌 HTTP 服务、判题子进程、WebSocket 连接）。
type App struct {
	srv            *server.Handle
	judge          *judge.Judge
	hub            *ws.Hub
	ctx            context.Context
	tray           systemTray
	exitRequested  atomic.Bool
	closePrompting atomic.Bool
	shutdownOnce   sync.Once
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	a.startTray(ctx)
	log.Printf("OJqACM 桌面端已启动：%s", a.srv.URL())
}

func (a *App) shutdown(ctx context.Context) {
	a.stopService()
	if a.tray != nil {
		a.tray.Quit()
	}
}

func (a *App) stopService() {
	a.shutdownOnce.Do(func() {
		log.Printf("OJqACM 桌面端退出，正在停止内嵌服务")
		if a.judge != nil {
			a.judge.Shutdown()
		}
		if a.hub != nil {
			a.hub.Close()
		}
		a.srv.Shutdown()
	})
}
