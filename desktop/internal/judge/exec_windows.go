//go:build windows

// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package judge

import (
	"os"
	"os/exec"
	"strconv"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

func hideWindow(cmd *exec.Cmd) {
	if cmd.SysProcAttr == nil {
		cmd.SysProcAttr = &syscall.SysProcAttr{}
	}
	cmd.SysProcAttr.HideWindow = true
}

// prepareSpawn 运行测试程序前的平台准备：Windows 隐藏窗口（不建新进程组）。
func prepareSpawn(cmd *exec.Cmd) { hideWindow(cmd) }

func prlimitAvailable() bool { return false }

func exitCodeOf(ps *os.ProcessState) (int, bool) {
	return ps.ExitCode(), false
}

// attachJob 把子进程放进 Job Object（关句柄即杀整棵进程树）。
func attachJob(h *procHandle) {
	job, err := windows.CreateJobObject(nil, nil)
	if err != nil {
		return
	}
	var info windows.JOBOBJECT_EXTENDED_LIMIT_INFORMATION
	info.BasicLimitInformation.LimitFlags = windows.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
	if _, err := windows.SetInformationJobObject(job, windows.JobObjectExtendedLimitInformation, uintptr(unsafe.Pointer(&info)), uint32(unsafe.Sizeof(info))); err != nil {
		_ = windows.CloseHandle(job)
		return
	}
	proc, err := windows.OpenProcess(windows.PROCESS_SET_QUOTA|windows.PROCESS_TERMINATE, false, uint32(h.pid))
	if err != nil {
		_ = windows.CloseHandle(job)
		return
	}
	defer windows.CloseHandle(proc)
	if err := windows.AssignProcessToJobObject(job, proc); err != nil {
		_ = windows.CloseHandle(job)
		return
	}
	h.job = uintptr(job)
}

func platformKill(h *procHandle) {
	if h.job != 0 {
		if err := windows.TerminateJobObject(windows.Handle(h.job), 1); err == nil {
			return
		}
	}
	cmd := exec.Command("taskkill", "/PID", strconv.Itoa(h.pid), "/T", "/F")
	hideWindow(cmd)
	_ = cmd.Run()
}

func platformClose(h *procHandle) {
	if h.job != 0 {
		_ = windows.CloseHandle(windows.Handle(h.job))
		h.job = 0
	}
}

// Windows 进程内存读取：直接调用 psapi!GetProcessMemoryInfo（WorkingSetSize，与 tasklist 的“内存使用”同口径）。
// 此前每次采样/预热都启动一次 tasklist，部分机器上单次超过 1 秒，导致判题远慢于 Node 网页版；
// 直接查询为微秒级且不创建额外进程。
var (
	modPsapi                 = windows.NewLazySystemDLL("psapi.dll")
	procGetProcessMemoryInfo = modPsapi.NewProc("GetProcessMemoryInfo")
)

type processMemoryCounters struct {
	Cb                         uint32
	PageFaultCount             uint32
	PeakWorkingSetSize         uintptr
	WorkingSetSize             uintptr
	QuotaPeakPagedPoolUsage    uintptr
	QuotaPagedPoolUsage        uintptr
	QuotaPeakNonPagedPoolUsage uintptr
	QuotaNonPagedPoolUsage     uintptr
	PagefileUsage              uintptr
	PeakPagefileUsage          uintptr
}

func readProcessMemoryKB(pid int) int {
	if pid <= 0 {
		return 0
	}
	h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION|windows.PROCESS_VM_READ, false, uint32(pid))
	if err != nil {
		h, err = windows.OpenProcess(windows.PROCESS_QUERY_INFORMATION|windows.PROCESS_VM_READ, false, uint32(pid))
		if err != nil {
			return 0
		}
	}
	defer windows.CloseHandle(h)
	var pmc processMemoryCounters
	pmc.Cb = uint32(unsafe.Sizeof(pmc))
	r1, _, _ := procGetProcessMemoryInfo.Call(uintptr(h), uintptr(unsafe.Pointer(&pmc)), uintptr(pmc.Cb))
	if r1 == 0 {
		return 0
	}
	return int(pmc.WorkingSetSize / 1024)
}

// readMemoryKBAsync 读取进程内存（KB）；与 readMemoryKBSync 一样改为直接查询。
func (j *Judge) readMemoryKBAsync(pid int) int { return readProcessMemoryKB(pid) }

// readMemoryKBSync 同步读取进程内存（仅预热阶段使用）。
func (j *Judge) readMemoryKBSync(pid int) int { return readProcessMemoryKB(pid) }
