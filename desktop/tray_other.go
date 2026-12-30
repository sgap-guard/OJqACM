//go:build !windows

// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package main

import (
	"context"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

func newSystemTray(app *App) systemTray { return nil }

func showClosePrompt(ctx context.Context) int {
	result, err := runtime.MessageDialog(ctx, runtime.MessageDialogOptions{
		Type:    runtime.QuestionDialog,
		Title:   "OJqACM",
		Message: "关闭窗口后要最小化到任务栏吗？\n\n“是”：最小化窗口，后台服务继续运行。\n“否”：退出 OJqACM 并关闭本地服务。",
	})
	if err != nil {
		return closeChoiceCancel
	}
	switch result {
	case "Yes":
		return closeChoiceTray
	case "No":
		return closeChoiceExit
	default:
		return closeChoiceCancel
	}
}
