// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package main

import "embed"

// 前端静态资源：构建前由 scripts/sync-public.go 从仓库根的 public/ 同步到 web/public/，
// 再编译期嵌入（不修改、不改名源文件）。
//
//go:embed all:web/public
var webAssets embed.FS
