//go:build windows

// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package main

import (
	"context"
	_ "embed"
	"sync"
	"unsafe"

	"github.com/getlantern/systray"
	"golang.org/x/sys/windows"
)

//go:embed build/windows/icon.ico
var trayIcon []byte

type windowsTray struct {
	app       *App
	ready     chan struct{}
	done      chan struct{}
	readyOnce sync.Once
	doneOnce  sync.Once
	quitOnce  sync.Once
}

func newSystemTray(app *App) systemTray {
	t := &windowsTray{
		app:   app,
		ready: make(chan struct{}),
		done:  make(chan struct{}),
	}
	go systray.Run(t.onReady, t.onExit)
	return t
}

func (t *windowsTray) Ready() bool {
	select {
	case <-t.ready:
		return true
	default:
		return false
	}
}

func (t *windowsTray) Quit() {
	t.quitOnce.Do(func() {
		if t.Ready() {
			systray.Quit()
		}
	})
}

func (t *windowsTray) onReady() {
	systray.SetIcon(trayIcon)
	systray.SetTitle("OJqACM")
	systray.SetTooltip("OJqACM 本地 Online Judge")
	openItem := systray.AddMenuItem("打开主界面", "显示 OJqACM 主窗口")
	quitItem := systray.AddMenuItem("退出服务", "退出 OJqACM 并关闭本地服务")
	t.readyOnce.Do(func() { close(t.ready) })
	go func() {
		for {
			select {
			case <-openItem.ClickedCh:
				t.app.showWindow()
			case <-quitItem.ClickedCh:
				t.app.requestExit()
			case <-t.done:
				return
			}
		}
	}()
}

func (t *windowsTray) onExit() {
	t.doneOnce.Do(func() { close(t.done) })
}

var (
	user32         = windows.NewLazySystemDLL("user32.dll")
	procMessageBox = user32.NewProc("MessageBoxW")
)

// showClosePrompt 返回 closeChoiceTray / closeChoiceExit / closeChoiceCancel。
func showClosePrompt(ctx context.Context) int {
	const (
		mbYesNoCancel  = 0x00000003
		mbIconQuestion = 0x00000020
		idYes          = 6
		idNo           = 7
	)
	title, _ := windows.UTF16PtrFromString("OJqACM")
	prompt := `关闭窗口后要最小化到托盘任务栏吗？

“是”：隐藏窗口并驻留托盘，后台服务继续运行。
“否”：退出 OJqACM 并关闭本地服务。
“取消”：返回窗口。`
	text, _ := windows.UTF16PtrFromString(prompt)
	r, _, _ := procMessageBox.Call(0, uintptr(unsafe.Pointer(text)), uintptr(unsafe.Pointer(title)), uintptr(mbYesNoCancel|mbIconQuestion))
	switch int(r) {
	case idYes:
		return closeChoiceTray
	case idNo:
		return closeChoiceExit
	default:
		return closeChoiceCancel
	}
}
