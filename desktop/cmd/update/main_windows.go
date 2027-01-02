//go:build windows

// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

// OJqACM Windows 更新助手：等待主程序退出后解压发行包、覆盖程序文件并重启。
package main

import (
	"archive/zip"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"golang.org/x/sys/windows"
)

var (
	pid       = flag.Int("pid", 0, "等待退出的主程序 PID")
	archive   = flag.String("archive", "", "更新 zip 路径")
	targetDir = flag.String("target", "", "安装目录")
	exeName   = flag.String("exe", "OJqACM.exe", "重启的可执行文件名")
	logPath   = flag.String("log", "", "日志路径，默认 target/update.log")
	restart   = flag.Bool("restart", true, "覆盖完成后重启主程序")
)

func main() {
	flag.Parse()
	if err := run(); err != nil {
		log.Printf("UPDATE FAILED: %v", err)
		os.Exit(1)
	}
}

func run() error {
	if *archive == "" || *targetDir == "" {
		return errors.New("--archive 和 --target 必须指定")
	}
	archivePath, err := filepath.Abs(*archive)
	if err != nil {
		return err
	}
	target, err := filepath.Abs(*targetDir)
	if err != nil {
		return err
	}
	exe := *exeName
	if !filepath.IsAbs(exe) {
		exe = filepath.Join(target, exe)
	}
	exe, err = filepath.Abs(exe)
	if err != nil {
		return err
	}
	if !isUnder(target, exe) {
		return fmt.Errorf("重启程序不在安装目录内: %s", exe)
	}
	if _, err := os.Stat(archivePath); err != nil {
		return fmt.Errorf("更新包不可读: %w", err)
	}
	if st, err := os.Stat(target); err != nil || !st.IsDir() {
		return fmt.Errorf("安装目录不可用: %s", target)
	}
	logFile := *logPath
	if logFile == "" {
		logFile = filepath.Join(target, "update.log")
	}
	if f, err := os.OpenFile(logFile, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o644); err == nil {
		defer f.Close()
		log.SetOutput(io.MultiWriter(os.Stderr, f))
	}
	log.Printf("update start: pid=%d archive=%s target=%s", *pid, archivePath, target)

	if *pid > 0 {
		if err := waitProcess(*pid); err != nil {
			return err
		}
		time.Sleep(500 * time.Millisecond)
	}

	stage, err := os.MkdirTemp("", "ojqacm-update-*")
	if err != nil {
		return err
	}
	defer os.RemoveAll(stage)
	if err := extractZip(archivePath, stage); err != nil {
		return err
	}
	backup, err := os.MkdirTemp("", "ojqacm-backup-*")
	if err != nil {
		return err
	}
	defer os.RemoveAll(backup)
	if err := applyTree(stage, target, backup); err != nil {
		return err
	}
	log.Printf("update applied: %s", target)
	if *restart {
		cmd := exec.Command(exe)
		cmd.Dir = target
		if err := cmd.Start(); err != nil {
			return fmt.Errorf("启动新版本失败: %w", err)
		}
		log.Printf("restarted: %s pid=%d", exe, cmd.Process.Pid)
	}
	return nil
}

func waitProcess(pid int) error {
	deadline := time.Now().Add(30 * time.Second)
	for {
		h, err := windows.OpenProcess(windows.SYNCHRONIZE, false, uint32(pid))
		if err == nil {
			defer windows.CloseHandle(h)
			_, err = windows.WaitForSingleObject(h, windows.INFINITE)
			if err != nil {
				return fmt.Errorf("等待主程序退出失败: %w", err)
			}
			return nil
		}
		if errors.Is(err, windows.ERROR_INVALID_PARAMETER) {
			return nil // 进程已不存在
		}
		if time.Now().After(deadline) {
			return fmt.Errorf("无法等待主程序 PID %d: %w", pid, err)
		}
		time.Sleep(100 * time.Millisecond)
	}
}

func extractZip(zipPath, dest string) error {
	zr, err := zip.OpenReader(zipPath)
	if err != nil {
		return fmt.Errorf("打开更新包失败: %w", err)
	}
	defer zr.Close()
	if len(zr.File) == 0 {
		return errors.New("更新包为空")
	}
	prefix := commonPrefix(zr.File)
	for _, f := range zr.File {
		name := filepath.ToSlash(f.Name)
		name = strings.TrimPrefix(name, prefix)
		name = strings.TrimPrefix(name, "/")
		if name == "" || strings.HasSuffix(name, "/") {
			continue
		}
		rel := filepath.FromSlash(name)
		if !safeRel(rel) {
			return fmt.Errorf("更新包包含非法路径: %s", f.Name)
		}
		out := filepath.Join(dest, rel)
		if !isUnder(dest, out) {
			return fmt.Errorf("更新包路径越界: %s", f.Name)
		}
		if f.FileInfo().IsDir() {
			if err := os.MkdirAll(out, 0o755); err != nil {
				return err
			}
			continue
		}
		if err := os.MkdirAll(filepath.Dir(out), 0o755); err != nil {
			return err
		}
		rc, err := f.Open()
		if err != nil {
			return err
		}
		wc, err := os.OpenFile(out, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o644)
		if err != nil {
			rc.Close()
			return err
		}
		_, cpErr := io.Copy(wc, rc)
		rc.Close()
		wc.Close()
		if cpErr != nil {
			return cpErr
		}
	}
	return nil
}

func commonPrefix(files []*zip.File) string {
	prefix := ""
	for _, f := range files {
		name := filepath.ToSlash(f.Name)
		if strings.HasSuffix(name, "/") {
			continue
		}
		i := strings.IndexByte(name, '/')
		if i < 0 {
			return ""
		}
		p := name[:i+1]
		if prefix == "" {
			prefix = p
		} else if prefix != p {
			return ""
		}
	}
	return prefix
}

func safeRel(rel string) bool {
	if rel == "" || filepath.IsAbs(rel) {
		return false
	}
	clean := filepath.Clean(rel)
	return clean != ".." && !strings.HasPrefix(clean, ".."+string(os.PathSeparator))
}

func isUnder(root, p string) bool {
	root, _ = filepath.Abs(root)
	p, _ = filepath.Abs(p)
	rel, err := filepath.Rel(root, p)
	return err == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(os.PathSeparator))
}

func skipUpdatePath(rel string) bool {
	parts := strings.Split(filepath.ToSlash(rel), "/")
	if len(parts) == 0 {
		return true
	}
	switch strings.ToLower(parts[0]) {
	case "data", "update.exe", "update.log":
		return true
	}
	return false
}

func applyTree(stage, target, backup string) error {
	var backed, created []string
	rollback := func() {
		for i := len(backed) - 1; i >= 0; i-- {
			_ = copyFile(filepath.Join(backup, backed[i]), filepath.Join(target, backed[i]))
		}
		for i := len(created) - 1; i >= 0; i-- {
			_ = os.Remove(filepath.Join(target, created[i]))
		}
	}
	err := filepath.WalkDir(stage, func(src string, d os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			return nil
		}
		rel, err := filepath.Rel(stage, src)
		if err != nil || skipUpdatePath(rel) {
			return err
		}
		dst := filepath.Join(target, rel)
		if !isUnder(target, dst) {
			return fmt.Errorf("目标路径越界: %s", rel)
		}
		if _, err := os.Stat(dst); err == nil {
			bak := filepath.Join(backup, rel)
			if err := copyFile(dst, bak); err != nil {
				return fmt.Errorf("备份 %s 失败: %w", rel, err)
			}
			backed = append(backed, rel)
		} else if errors.Is(err, os.ErrNotExist) {
			created = append(created, rel)
		} else {
			return err
		}
		if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
			return err
		}
		if err := copyFile(src, dst); err != nil {
			return fmt.Errorf("覆盖 %s 失败: %w", rel, err)
		}
		return nil
	})
	if err != nil {
		rollback()
		return fmt.Errorf("应用更新失败，已回滚: %w", err)
	}
	return nil
}

func copyFile(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
		return err
	}
	out, err := os.OpenFile(dst, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	_, cpErr := io.Copy(out, in)
	closeErr := out.Close()
	if cpErr != nil {
		return cpErr
	}
	return closeErr
}
