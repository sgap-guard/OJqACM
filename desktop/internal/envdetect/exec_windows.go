// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

//go:build windows

package envdetect

import (
	"os/exec"
	"syscall"
)

func hideWindow(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
}
