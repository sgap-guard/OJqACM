#!/usr/bin/env sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) SGAP
# 停止全部 OJqACM 服务：所有实例、所有端口
set -u

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)
cd "$ROOT" || exit 1
PID_FILE="$ROOT/.ojq.pid"
SERVER_JS="$ROOT/server.js"
PORT="${PORT:-28500}"

# Windows 下的 Git Bash / MSYS：复用 stop.ps1，行为与 stop.bat 完全一致
case "$(uname -s 2>/dev/null || echo unknown)" in
  MINGW*|MSYS*|CYGWIN*)
    if command -v powershell.exe >/dev/null 2>&1; then
      PS1_FILE="$ROOT/stop.ps1"
      if command -v cygpath >/dev/null 2>&1; then PS1_FILE=$(cygpath -w "$PS1_FILE"); fi
      exec powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$PS1_FILE"
    fi
    ;;
esac

echo "正在停止全部 OJqACM 服务（所有实例，含所有端口）..."

TMP=$(mktemp 2>/dev/null) || TMP="$ROOT/.ojq.stop.tmp"
SNAP="$TMP.ps"
: > "$TMP" || exit 1
trap 'rm -f "$TMP" "$SNAP"' EXIT INT TERM

# 1) PID 文件：兼容旧脚本，以及手工执行 node server.js 的实例
if [ -f "$PID_FILE" ]; then
  grep -o '[0-9][0-9]*' "$PID_FILE" >> "$TMP" 2>/dev/null || true
fi

# 2) 命令行含本项目 server.js 绝对路径的进程（启动脚本都用绝对路径启动）
ps -eo pid=,command= > "$SNAP" 2>/dev/null || true
if [ -f "$SNAP" ]; then
  grep -F "$SERVER_JS" "$SNAP" 2>/dev/null | awk '{ print $1 }' >> "$TMP"
fi

# 3) 默认端口（或 PORT 指定端口）上的监听进程
if command -v lsof >/dev/null 2>&1; then
  lsof -nP -iTCP:"$PORT" -sTCP:LISTEN -t >> "$TMP" 2>/dev/null || true
elif command -v ss >/dev/null 2>&1; then
  ss -ltnp 2>/dev/null | grep -F ":$PORT " | sed -n 's/.*pid=\([0-9][0-9]*\).*/\1/p' >> "$TMP"
elif command -v fuser >/dev/null 2>&1; then
  fuser -n tcp "$PORT" 2>/dev/null | tr ' ' '\n' | grep -E '^[0-9]+$' >> "$TMP" || true
elif command -v netstat >/dev/null 2>&1; then
  netstat -ano -p tcp 2>/dev/null | awk -v p=":$PORT" '$2 ~ (p "$") && $0 ~ /LISTENING/ { print $NF }' >> "$TMP"
fi

is_ojq() {
  pid=$1
  cmd=$(ps -p "$pid" -o command= 2>/dev/null || true)
  [ -n "$cmd" ] || return 1
  case "$cmd" in *node*) ;; *) return 1 ;; esac
  case "$cmd" in *server.js*) return 0 ;; *) return 1 ;; esac
}

count=0
for pid in $(sort -u "$TMP" | grep -E '^[0-9]+$'); do
  if is_ojq "$pid"; then
    echo "  正在停止 PID=$pid"
    kill "$pid" 2>/dev/null || true
    n=0
    while kill -0 "$pid" 2>/dev/null && [ "$n" -lt 5 ]; do
      sleep 1
      n=$((n + 1))
    done
    if kill -0 "$pid" 2>/dev/null; then kill -9 "$pid" 2>/dev/null || true; fi
    count=$((count + 1))
  fi
done

rm -f "$PID_FILE"
if [ "$count" -eq 0 ]; then
  echo "未发现运行中的 OJqACM 服务：所有服务均已停止。"
else
  echo "已停止 $count 个 OJqACM 服务：所有实例、全部端口均已结束。"
fi
