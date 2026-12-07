#!/usr/bin/env bash
# OJqACM · Linux 判题沙箱（isolate）授权 / 安装脚本
#
# 用法（必须 root）：
#   sudo bash tools/isolate-setup.sh              # 优先复用系统已安装的 isolate，只补权限
#   sudo FORCE=1 bash tools/isolate-setup.sh      # 忽略系统包，强制从源码编译安装
#   sudo OJ_USER=alice bash tools/isolate-setup.sh  # 指定要授权的普通用户（默认取 sudo 调用者）
#
# 做的事：
#   1. 检测 isolate：已安装（系统包或 /usr/local）则复用，未安装才从源码编译安装
#   2. 给运行 OJ 服务的普通用户授予执行权限：
#      - 优先用 ACL（setfacl，立即生效，无需重新登录）
#      - 没有 setfacl 时把用户加入 isolate 组（需要重新登录才生效）
#   3. 确保 isolate-cg-keeper（cgroup 限额）处于 active
#   4. 以该普通用户身份验签：版本、cgroup 根、沙箱内运行命令
#
# 脚本可重复执行，只做缺失的动作。

set -euo pipefail

ISOLATE_TAG="${ISOLATE_TAG:-v2.7}"
ISOLATE_SRC_URL="https://codeload.github.com/ioi/isolate/tar.gz/refs/tags/${ISOLATE_TAG}"
BUILD_DIR="${BUILD_DIR:-/tmp/isolate-build}"
SUBRANGE_START="${SUBRANGE_START:-100000}"
SUBRANGE_SIZE="${SUBRANGE_SIZE:-65536}"

log() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m[提示] %s\033[0m\n' "$*"; }
die() { printf '\033[1;31m[失败] %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "需要 root 权限，请用 sudo bash tools/isolate-setup.sh"

# 目标普通用户：OJ_USER > sudo 调用者 > logname
OJ_USER="${OJ_USER:-${SUDO_USER:-}}"
[ -n "$OJ_USER" ] || OJ_USER="$(logname 2>/dev/null || true)"
[ -n "$OJ_USER" ] || die "无法判断要授权的用户，请显式指定：sudo OJ_USER=<用户名> bash tools/isolate-setup.sh"
id "$OJ_USER" >/dev/null 2>&1 || die "用户不存在：$OJ_USER"
OJ_GROUP="$(id -gn "$OJ_USER")"

log "目标用户：$OJ_USER（组 $OJ_GROUP）"

# ---------- 1. isolate 是否存在 ----------
ISOLATE_BIN="$(command -v isolate || true)"
if [ -n "$ISOLATE_BIN" ] && [ "${FORCE:-0}" != "1" ]; then
  log "复用已安装的 isolate：$ISOLATE_BIN"
  SYS_PKG=1
  if dpkg -S "$ISOLATE_BIN" >/dev/null 2>&1; then
    warn "该 binary 由系统包管理（$(dpkg -S "$ISOLATE_BIN" 2>/dev/null | cut -d: -f1)），权限改动可能被升级覆盖"
  fi
else
  SYS_PKG=0
  log "从源码编译安装 isolate ${ISOLATE_TAG}"

  need_pkg=0
  [ -f /usr/include/sys/capability.h ] || need_pkg=1
  [ -f /usr/include/seccomp.h ] || need_pkg=1
  [ -f /usr/include/systemd/sd-daemon.h ] || need_pkg=1
  command -v pkg-config >/dev/null 2>&1 || need_pkg=1
  command -v make >/dev/null 2>&1 || need_pkg=1
  command -v gcc >/dev/null 2>&1 || need_pkg=1
  if [ "$need_pkg" = "1" ]; then
    log "安装编译依赖"
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -y || warn "apt-get update 失败，继续尝试安装"
    apt-get install -y build-essential libcap-dev libseccomp-dev libsystemd-dev pkg-config curl ca-certificates \
      || die "依赖安装失败，请检查网络或软件源"
  fi

  rm -rf "$BUILD_DIR"
  mkdir -p "$BUILD_DIR"
  if ! curl -fsSL --max-time 300 -o "$BUILD_DIR/isolate.tar.gz" "$ISOLATE_SRC_URL"; then
    warn "从 GitHub 下载失败，尝试镜像"
    curl -fsSL --max-time 300 -o "$BUILD_DIR/isolate.tar.gz" \
      "https://ghproxy.net/https://github.com/ioi/isolate/archive/refs/tags/${ISOLATE_TAG}.tar.gz" \
      || die "无法下载 isolate 源码，请手动下载后放到 ${BUILD_DIR}/isolate.tar.gz"
  fi
  tar xzf "$BUILD_DIR/isolate.tar.gz" -C "$BUILD_DIR"
  SRC_DIR="$(find "$BUILD_DIR" -maxdepth 1 -type d -name 'isolate-*' | head -1)"
  [ -n "$SRC_DIR" ] || die "解压后找不到 isolate 源码目录"
  make -C "$SRC_DIR" || die "编译失败"
  make -C "$SRC_DIR" install || die "安装失败"
  ISOLATE_BIN="$(command -v isolate || echo /usr/local/bin/isolate)"
fi

ISOLATE_BIN="$(readlink -f "$ISOLATE_BIN")"
log "isolate 路径：$ISOLATE_BIN"

# ---------- 2. 授予普通用户执行权限 ----------
# 目标：$OJ_USER 能直接执行 setuid 的 isolate。系统包里 isolate 常被收紧成 4750 root:isolate，
# 而 /usr 在部分发行版（含只读 overlay 的不可变系统）根本不可写，因此按以下顺序尝试：
#   a) 已经可执行 → 不动
#   b) ACL 单独授权（立即生效、可撤销、不改包）
#   c) chgrp/chmod 原文件（可写文件系统时）
#   d) 把 binary 以 4755 安装到 /usr/local/bin（上游 make install 的标准做法，/usr 只读时的唯一办法）
log "给 $OJ_USER 授予执行 $ISOLATE_BIN 的权限"

user_can_run() {
  su -s /bin/sh "$OJ_USER" -c "'$1' --version" >/dev/null 2>&1
}

GRANTED=""
if user_can_run "$ISOLATE_BIN"; then
  GRANTED="already"
  log "该用户已可执行（权限 $(stat -c '%a' "$ISOLATE_BIN")），无需改动"
elif command -v setfacl >/dev/null 2>&1 && setfacl -m "u:${OJ_USER}:r-x" "$ISOLATE_BIN" 2>/dev/null && user_can_run "$ISOLATE_BIN"; then
  GRANTED="acl"
  log "已用 ACL 授权（立即生效、无需重新登录）"
else
  if getent group isolate >/dev/null 2>&1 && id -nG "$OJ_USER" | tr ' ' '\n' | grep -qx isolate; then
    : # 已在组里仍不可执行，说明权限位较窄，走到下面的复制方案
  fi
  if chgrp isolate "$ISOLATE_BIN" 2>/dev/null && chmod 4750 "$ISOLATE_BIN" 2>/dev/null \
     && ! id -nG "$OJ_USER" | tr ' ' '\n' | grep -qx isolate; then
    usermod -aG isolate "$OJ_USER" 2>/dev/null || true
  fi
  if user_can_run "$ISOLATE_BIN"; then
    GRANTED="chmod"
    log "已调整原文件权限并授权（若走组授权需重新登录才生效）"
  else
    log "原文件所在文件系统不可写，改安装到 /usr/local/bin（4755，上游标准做法）"
    if [ "$ISOLATE_BIN" != "/usr/local/bin/isolate" ]; then
      install -d -m 755 /usr/local/bin
      install -o root -g root -m 4755 "$ISOLATE_BIN" /usr/local/bin/isolate \
        || die "无法安装到 /usr/local/bin/isolate"
      ISOLATE_BIN="/usr/local/bin/isolate"
    fi
    user_can_run "$ISOLATE_BIN" || die "安装后 $OJ_USER 仍无法执行 $ISOLATE_BIN"
    GRANTED="local-copy"
    log "已安装 $ISOLATE_BIN（4755 root:root），沿用原配置 /etc/isolate"
  fi
fi

# ---------- 3. cgroup keeper ----------
log "检查 isolate-cg-keeper（cgroup 限额依赖它）"
KEEPER_UNIT=""
for u in isolate.service isolate-cg-keeper.service; do
  if systemctl list-unit-files "$u" >/dev/null 2>&1 && systemctl cat "$u" >/dev/null 2>&1; then
    KEEPER_UNIT="$u"
    break
  fi
done
if [ -n "$KEEPER_UNIT" ]; then
  systemctl enable --now "$KEEPER_UNIT" >/dev/null 2>&1 || warn "启动 $KEEPER_UNIT 失败"
  sleep 1
  STATE="$(systemctl is-active "$KEEPER_UNIT" 2>/dev/null || true)"
  echo "$KEEPER_UNIT 状态：$STATE"
  [ "$STATE" = "active" ] || warn "cg-keeper 未 active，将以 rlimit 模式运行（隔离不变，内存限额精度略低）"
else
  warn "未找到 isolate-cg-keeper 的 systemd unit，将以 rlimit 模式运行"
fi

# ---------- 4. 以普通用户身份验签 ----------
log "以 $OJ_USER 身份验签"
su -s /bin/sh "$OJ_USER" -c "'$ISOLATE_BIN' --version" || die "普通用户仍无法执行 isolate，请检查权限或重新登录"
CG_ROOT="$(su -s /bin/sh "$OJ_USER" -c "'$ISOLATE_BIN' --print-cg-root" 2>/dev/null || true)"
if [ -n "$CG_ROOT" ]; then echo "cgroup 根：$CG_ROOT"; else warn "普通用户拿不到 cgroup 根，将以 rlimit 模式运行"; fi

BOX_DIR="$(su -s /bin/sh "$OJ_USER" -c "'$ISOLATE_BIN' --box-id=9 --init" 2>/dev/null || true)"
if [ -z "$BOX_DIR" ]; then
  warn "普通用户创建沙箱失败（box_root 权限或 subuid 映射问题）"
else
  printf 'ok\n' > "$BOX_DIR/box/in.txt" 2>/dev/null || warn "无法写入 box 目录：$BOX_DIR/box"
  su -s /bin/sh "$OJ_USER" -c "'$ISOLATE_BIN' --box-id=9 --env=PATH=/usr/bin:/bin \
    --stdin=/box/in.txt --stdout=/box/out.txt --stderr=/box/err.txt --run -- /bin/sh -c 'cat /box/in.txt'" >/dev/null 2>&1 \
    && { OUT="$(cat "$BOX_DIR/box/out.txt" 2>/dev/null || true)"; [ "$OUT" = "ok" ] && echo "沙箱内运行验签通过（输出 $OUT）" || warn "沙箱验签输出异常：$OUT"; } \
    || warn "沙箱内运行失败，请检查 cgroup 与 box 目录权限"
  su -s /bin/sh "$OJ_USER" -c "'$ISOLATE_BIN' --box-id=9 --cleanup" >/dev/null 2>&1 || true
fi

log "完成"
cat <<EOF
已完成 isolate 授权/安装（授权方式：${GRANTED}）。接下来：
  1. 若 OJ 服务正在运行，进入「设置 → 判题执行方式」点「重新检测 isolate」，后端应变为 isolate 沙箱；
     没有运行则直接启动服务（./start-local.sh），启动横幅会显示「判题隔离 : isolate 沙箱已启用」。
  2. 判题后可在提交详情看到判题后端标记（isolate / local）。
  3. 需要撤销授权时：setfacl -x u:${OJ_USER} ${ISOLATE_BIN}（ACL 方式）
     或 gpasswd -d ${OJ_USER} isolate（组方式）。
EOF