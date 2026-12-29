//go:build !windows

// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package judge

import (
	"bufio"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"syscall"
)

func hideWindow(cmd *exec.Cmd) {}

// prepareSpawn 让子进程成为新进程组组长（便于整组强杀）。
func prepareSpawn(cmd *exec.Cmd) {
	if cmd.SysProcAttr == nil {
		cmd.SysProcAttr = &syscall.SysProcAttr{}
	}
	cmd.SysProcAttr.Setpgid = true
}

func exitCodeOf(ps *os.ProcessState) (int, bool) {
	if ws, ok := ps.Sys().(syscall.WaitStatus); ok {
		if ws.Signaled() {
			return -1, true
		}
		return ws.ExitStatus(), false
	}
	return ps.ExitCode(), false
}

func attachJob(h *procHandle)  {}
func platformClose(h *procHandle) {}

func platformKill(h *procHandle) {
	if err := syscall.Kill(-h.pid, syscall.SIGKILL); err != nil {
		_ = syscall.Kill(h.pid, syscall.SIGKILL)
	}
}

var prlimitOnce sync.Once
var prlimitOK bool

func prlimitAvailable() bool {
	prlimitOnce.Do(func() {
		cmd := exec.Command("prlimit", "--version")
		if err := cmd.Run(); err == nil {
			prlimitOK = true
		}
	})
	return prlimitOK
}

func readProcMemoryKB(pid int) int {
	f, err := os.Open("/proc/" + strconv.Itoa(pid) + "/status")
	if err != nil {
		return 0
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		line := sc.Text()
		if strings.HasPrefix(line, "VmRSS:") {
			fields := strings.Fields(line)
			if len(fields) >= 2 {
				n, _ := strconv.Atoi(fields[1])
				return n
			}
		}
	}
	return 0
}

func (j *Judge) readMemoryKBAsync(pid int) int { return readProcMemoryKB(pid) }

func (j *Judge) readMemoryKBSync(pid int) int { return readProcMemoryKB(pid) }
