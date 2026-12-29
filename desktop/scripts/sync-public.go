// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

//go:build ignore

// 构建前同步步骤（在 desktop/ 目录下执行）：
//   go run scripts/sync-public.go
//
// 1) public/ -> desktop/web/public/，供 go:embed 嵌入前端；
// 2) lib/seed-*.json -> desktop/internal/store/seed/，供 store 包嵌入种子数据。
// 生成目录均在 .gitignore 中忽略，源文件不做任何修改。
package main

import (
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

func main() {
	cwd, err := os.Getwd()
	if err != nil {
		fatal(err)
	}
	desktopDir := cwd
	if filepath.Base(desktopDir) != "desktop" {
		if _, err := os.Stat(filepath.Join(cwd, "desktop", "go.mod")); err == nil {
			desktopDir = filepath.Join(cwd, "desktop")
		} else {
			fatalf("请在 desktop/ 目录（或仓库根）下运行：当前目录 %s", cwd)
		}
	}
	repoDir := filepath.Dir(desktopDir)

	publicSrc := filepath.Join(repoDir, "public")
	publicDst := filepath.Join(desktopDir, "web", "public")
	if _, err := os.Stat(filepath.Join(publicSrc, "index.html")); err != nil {
		fatalf("未找到前端源码 %s: %v", publicSrc, err)
	}
	if err := copyTree(publicSrc, publicDst, nil); err != nil {
		fatal(err)
	}
	fmt.Println("已同步前端:", publicSrc, "->", publicDst)

	libDir := filepath.Join(repoDir, "lib")
	seedDst := filepath.Join(desktopDir, "internal", "store", "seed")
	if err := os.MkdirAll(seedDst, 0o755); err != nil {
		fatal(err)
	}
	seedNames := []string{"seed-problems.json", "seed-lists.json", "seed-algorithm-problems.json", "seed-algorithm-lists.json"}
	for _, name := range seedNames {
		if err := copyFile(filepath.Join(libDir, name), filepath.Join(seedDst, name)); err != nil {
			fatal(err)
		}
	}
	fmt.Println("已同步种子数据:", len(seedNames), "个文件 ->", seedDst)
}

func copyTree(src, dst string, filter func(rel string) bool) error {
	if err := os.RemoveAll(dst); err != nil {
		return err
	}
	return filepath.WalkDir(src, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(src, p)
		if err != nil {
			return err
		}
		if filter != nil && !filter(rel) {
			return nil
		}
		target := filepath.Join(dst, rel)
		if d.IsDir() {
			return os.MkdirAll(target, 0o755)
		}
		return copyFile(p, target)
	})
}

func copyFile(src, dst string) error {
	if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
		return err
	}
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.Create(dst)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		out.Close()
		return err
	}
	return out.Close()
}

func fatal(err error) {
	fmt.Fprintln(os.Stderr, "sync-public:", err)
	os.Exit(1)
}

func fatalf(f string, a ...any) {
	fmt.Fprintln(os.Stderr, "sync-public: "+strings.TrimSpace(f), fmt.Sprint(a...))
	os.Exit(1)
}
