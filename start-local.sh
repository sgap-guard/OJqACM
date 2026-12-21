#!/usr/bin/env sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) SGAP
set -e

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)
cd "$ROOT"

if ! command -v node >/dev/null 2>&1; then
  echo "错误：未找到 Node.js，请先安装 Node.js 并确保 node 在 PATH 中。" >&2
  exit 1
fi

PORT="${PORT:-28500}"
export PORT

echo "正在启动 OJqACM ..."
echo "监听地址：127.0.0.1:$PORT（仅本机可访问）"
echo "访问地址：http://localhost:$PORT"
echo "按 Ctrl+C 停止；也可运行 ./stop.sh 停止全部服务。"
echo

exec node "$ROOT/server.js"
