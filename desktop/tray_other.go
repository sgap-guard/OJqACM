//go:build !windows

// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package main

func newSystemTray(app *App) systemTray { return nil }

func showClosePrompt() int { return closeChoiceExit }
