// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package main

import (
	"context"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

const (
	closeChoiceCancel = iota
	closeChoiceTray
	closeChoiceExit
)

// systemTray 是平台托盘适配接口；非 Windows 平台返回 nil。
type systemTray interface {
	Ready() bool
	Quit()
}

func (a *App) startTray(ctx context.Context) {
	if a.tray != nil {
		return
	}
	a.tray = newSystemTray(a)
}

func (a *App) beforeClose(ctx context.Context) bool {
	if a.exitRequested.Load() {
		return false
	}
	if a.tray == nil || !a.tray.Ready() {
		// 没有可用托盘时按普通关闭处理，OnShutdown 会停止服务。
		return false
	}
	switch showClosePrompt() {
	case closeChoiceTray:
		go a.hideWindow()
		return true
	case closeChoiceExit:
		go a.requestExit()
		return true
	default:
		return true
	}
}

func (a *App) showWindow() {
	if a.ctx == nil {
		return
	}
	runtime.WindowShow(a.ctx)
	runtime.WindowUnminimise(a.ctx)
}

func (a *App) hideWindow() {
	if a.ctx == nil {
		return
	}
	runtime.WindowHide(a.ctx)
}

// requestExit 先停止内嵌服务，再让 Wails 退出；exitRequested 阻止再次弹出关闭确认。
func (a *App) requestExit() {
	if !a.exitRequested.CompareAndSwap(false, true) {
		return
	}
	a.stopService()
	if a.tray != nil {
		a.tray.Quit()
	}
	if a.ctx != nil {
		runtime.Quit(a.ctx)
	}
}
