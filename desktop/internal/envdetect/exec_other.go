// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

//go:build !windows

package envdetect

import "os/exec"

func hideWindow(cmd *exec.Cmd) {}
