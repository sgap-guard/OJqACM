//go:build !windows
// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package extsvc

import "os/exec"

func cookiesPlatformSupported() bool { return false }

func hideWindow(cmd *exec.Cmd) {}
