#!/usr/bin/env bash
# OJqACM · Linux 判题沙箱（isolate）安装脚本
#
# 用法：
#   bash tools/isolate-setup.sh                    # 普通用户运行，脚本自动通过 sudo 提权
#   sudo bash tools/isolate-setup.sh               # 已经是 root 也可以
#   sudo OJ_USER=alice bash tools/isolate-setup.sh # 指定要验签的普通用户（默认取 sudo 调用者）
#   sudo ISOLATE_SUITE=noble-isolate bash tools/isolate-setup.sh  # 手动指定 apt 源套件
#
# 安装方式与 README 第 12.3 节保持一致：使用 isolate 官方 Debian 仓库（www.ucw.cz），
# 不再从源码编译。步骤：
#   0. 非 root 时自动通过 sudo 重新执行（保留 OJ_USER / ISOLATE_SUITE）
#   1. 先安装 ca-certificates，再安装 curl / acl
#   2. 导入签名 key 到 /etc/apt/keyrings/isolate.asc
#   3. 按发行版代号写入 /etc/apt/sources.list.d/isolate.sources
#      Ubuntu 22.04 → jammy-isolate；Ubuntu 24.04 → noble-isolate
#   4. apt update && apt install isolate
#   5. 授权普通用户执行 isolate：加入 isolate 组（长期）+ setfacl（立即生效），
#      并确保 isolate 保持包默认的 4754 root:isolate（setuid root）
#   6. 确认 cgroup keeper（isolate.service / isolate-cg-keeper.service）处于 active
#   7. 以运行 OJ 服务的普通用户身份验签（--version / --print-cg-root / box 读写与执行）
#
# 脚本可重复执行，只做缺失的动作。

set -euo pipefail

KEYRING_DIR="/etc/apt/keyrings"
KEYRING_FILE="$KEYRING_DIR/isolate.asc"
SOURCE_FILE="/etc/apt/sources.list.d/isolate.sources"
REPO_URI="http://www.ucw.cz/isolate/debian/"
KEY_URL="https://www.ucw.cz/isolate/debian/signing-key.asc"

log() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m[提示] %s\033[0m\n' "$*"; }
die() { printf '\033[1;31m[失败] %s\033[0m\n' "$*" >&2; exit 1; }

SCRIPT_PATH="$(readlink -f "$0" 2>/dev/null || printf '%s' "$0")"

# ---------- 0. 自动提权 ----------
# 普通用户直接运行脚本时，自动用 sudo 重新执行自己；显式传递 OJ_USER / ISOLATE_SUITE，
# 避免 sudoers 的 env_reset 丢掉参数。已经是 root 时直接继续。
if [ "$(id -u)" -ne 0 ]; then
  log "当前不是 root，正在通过 sudo 重新执行（会提示输入密码）"
  command -v sudo >/dev/null 2>&1 || die "未找到 sudo：请改用 root 执行，或安装 sudo 后重试"
  if ! sudo env OJ_USER="${OJ_USER:-}" ISOLATE_SUITE="${ISOLATE_SUITE:-}" bash "$SCRIPT_PATH" "$@"; then
    die "提权失败：请确认当前用户有 sudo 权限，或直接执行 sudo bash tools/isolate-setup.sh"
  fi
  exit 0
fi

# 目标普通用户：OJ_USER > sudo 调用者 > SUDO_UID > logname
OJ_USER="${OJ_USER:-${SUDO_USER:-}}"
if [ -z "$OJ_USER" ] && [ -n "${SUDO_UID:-}" ]; then
  OJ_USER="$(getent passwd "$SUDO_UID" 2>/dev/null | cut -d: -f1)"
fi
[ -n "$OJ_USER" ] || OJ_USER="$(logname 2>/dev/null || true)"
[ -n "$OJ_USER" ] || die "无法判断要验签的用户，请显式指定：sudo OJ_USER=<用户名> bash tools/isolate-setup.sh"
id "$OJ_USER" >/dev/null 2>&1 || die "用户不存在：$OJ_USER"
log "目标用户：$OJ_USER（服务用该账号运行，也是沙箱的执行者）"

# ---------- 1. 基础依赖（先 ca-certificates，再 curl / acl） ----------
export DEBIAN_FRONTEND=noninteractive
log "更新软件源索引"
apt-get update -y || warn "apt-get update 失败，继续尝试"

# 后面要用 https 下载 isolate 签名 key；没有 ca-certificates 时 curl 会报证书校验失败，
# 所以必须先把 ca-certificates 装好。
log "安装 ca-certificates（HTTPS 下载签名 key 必需）"
apt-get install -y ca-certificates || die "ca-certificates 安装失败，请检查网络或软件源"

log "安装 curl / acl"
apt-get install -y curl acl || die "curl / acl 安装失败，请检查网络或软件源"

# ---------- 2. 发行版与源套件 ----------
CODENAME=""
if [ -r /etc/os-release ]; then
  # Ubuntu 用 UBUNTU_CODENAME，Debian 只有 VERSION_CODENAME
  # shellcheck disable=SC1091
  CODENAME="$(. /etc/os-release && printf '%s' "${UBUNTU_CODENAME:-${VERSION_CODENAME:-}}")"
fi
ARCH="$(dpkg --print-architecture 2>/dev/null || echo amd64)"

if [ -n "${ISOLATE_SUITE:-}" ]; then
  SUITE="$ISOLATE_SUITE"
  log "使用手动指定的源套件：$SUITE"
else
  case "$CODENAME" in
    jammy)  SUITE="jammy-isolate";  log "检测到 Ubuntu 22.04（jammy），使用 jammy-isolate" ;;
    noble)  SUITE="noble-isolate";  log "检测到 Ubuntu 24.04（noble），使用 noble-isolate" ;;
    *)
      SUITE="jammy-isolate"
      warn "未识别发行版代号「${CODENAME:-未知}」。官方仓库当前提供 jammy / noble 两套，默认按 jammy-isolate 安装（优先保证 amd64 可用）；如不适用请用 ISOLATE_SUITE=... 手动指定。"
      ;;
  esac
fi
[ "$ARCH" = "amd64" ] || warn "官方仓库以 amd64 为主，当前架构是 $ARCH，若 apt 找不到包请改用本机进程判题或自行编译 isolate。"

# ---------- 3. 导入签名 key ----------
log "导入签名 key：$KEYRING_FILE"
install -m 0755 -d "$KEYRING_DIR"
if [ ! -s "$KEYRING_FILE" ]; then
  curl -fsSL "$KEY_URL" -o "$KEYRING_FILE" || die "下载签名 key 失败：$KEY_URL"
fi
chmod a+r "$KEYRING_FILE"

# ---------- 4. 写入 apt 源 ----------
log "写入 apt 源：$SOURCE_FILE（$SUITE）"
cat > "$SOURCE_FILE" <<EOF
Types: deb
URIs: $REPO_URI
Suites: $SUITE
Components: main
Architectures: $ARCH
Signed-By: $KEYRING_FILE
EOF
chmod 0644 "$SOURCE_FILE"

# ---------- 5. 安装 isolate ----------
log "apt update && apt install isolate"
apt-get update -y || die "apt-get update 失败（isolate 源可能不可达，请检查网络代理）"
apt-get install -y isolate || die "isolate 安装失败；可检查 $SOURCE_FILE 与 $KEYRING_FILE 后重试，或临时改用本机进程判题"

ISOLATE_BIN="$(command -v isolate || true)"
[ -n "$ISOLATE_BIN" ] || die "isolate 已安装但不在 PATH 中，请检查 /usr/bin/isolate"
ISOLATE_BIN="$(readlink -f "$ISOLATE_BIN")"
log "isolate 路径：$ISOLATE_BIN（权限 $(stat -c '%a %U:%G' "$ISOLATE_BIN")）"

# ---------- 5.5 授权普通用户执行 isolate ----------
# Debian/Ubuntu 包把 isolate 装成 4754 root:isolate（setuid root，只有 root 与 isolate 组
# 可执行）。普通用户默认不在 isolate 组、也没有 ACL，直接执行会报 “权限不够”。
# 这里同时做两件事，缺一不可：
#   - usermod -aG isolate <user>：随 apt 升级保留，但需要重新登录 / 新终端才生效；
#   - setfacl -m u:<user>:r-x：立即生效，适合已经在运行 OJ 服务的窗口。
log "授权 $OJ_USER 执行 isolate"
MODE="$(stat -c '%a' "$ISOLATE_BIN")"
OWNER="$(stat -c '%U:%G' "$ISOLATE_BIN")"
case "$MODE" in
  4???) : ;;
  *)
    warn "isolate 当前权限为 $MODE $OWNER，缺少 setuid 位；恢复为包默认的 4754 root:isolate"
    chown root:isolate "$ISOLATE_BIN" 2>/dev/null || chown root:root "$ISOLATE_BIN" || true
    chmod 4754 "$ISOLATE_BIN" || warn "设置 setuid 位失败，请手动执行：sudo chown root:isolate $ISOLATE_BIN && sudo chmod 4754 $ISOLATE_BIN"
    ;;
esac
echo "isolate 权限：$(stat -c '%a %U:%G' "$ISOLATE_BIN")（4754 = setuid root + isolate 组可执行）"

if getent group isolate >/dev/null 2>&1; then
  if id -nG "$OJ_USER" | tr ' ' '\n' | grep -qx isolate; then
    echo "$OJ_USER 已在 isolate 组"
  elif usermod -aG isolate "$OJ_USER"; then
    echo "已把 $OJ_USER 加入 isolate 组（重新登录后生效）"
  else
    warn "加入 isolate 组失败，请手动执行：sudo usermod -aG isolate $OJ_USER"
  fi
else
  warn "系统里没有 isolate 组，跳过组授权；将只依赖 ACL"
fi

if command -v setfacl >/dev/null 2>&1; then
  if setfacl -m "u:${OJ_USER}:r-x" "$ISOLATE_BIN"; then
    echo "已为 $OJ_USER 设置 ACL（无需重新登录，立即生效）"
  else
    warn "设置 ACL 失败，请手动执行：sudo setfacl -m u:${OJ_USER}:r-x $ISOLATE_BIN"
  fi
else
  warn "未找到 setfacl（acl 包），只能依赖 isolate 组授权，请重新登录后使用"
fi

if findmnt -no OPTIONS --target "$ISOLATE_BIN" 2>/dev/null | grep -q nosuid; then
  warn "isolate 所在文件系统以 nosuid 挂载，setuid 会被忽略；请把 /usr 改到非 nosuid 挂载，或改用本机进程判题"
fi

# ---------- 6. cgroup keeper ----------
log "检查 cgroup keeper（cgroup 内存/进程数限额依赖它）"
KEEPER_UNIT=""
for u in isolate.service isolate-cg-keeper.service; do
  if systemctl cat "$u" >/dev/null 2>&1; then KEEPER_UNIT="$u"; break; fi
done
if [ -n "$KEEPER_UNIT" ]; then
  systemctl enable --now "$KEEPER_UNIT" >/dev/null 2>&1 || warn "启动 $KEEPER_UNIT 失败"
  sleep 1
  STATE="$(systemctl is-active "$KEEPER_UNIT" 2>/dev/null || true)"
  echo "$KEEPER_UNIT 状态：$STATE"
  [ "$STATE" = "active" ] || warn "keeper 未 active，将以 rlimit 模式运行（隔离不变，内存限额精度略低）"
else
  warn "未找到 keeper 的 systemd unit，将以 rlimit 模式运行"
fi

# ---------- 7. 以普通用户验签 ----------
log "以 $OJ_USER 身份验签"
su -s /bin/sh "$OJ_USER" -c "'$ISOLATE_BIN' --version" || die "普通用户无法执行 isolate，请检查权限"
CG_ROOT="$(su -s /bin/sh "$OJ_USER" -c "'$ISOLATE_BIN' --print-cg-root" 2>/dev/null || true)"
if [ -n "$CG_ROOT" ]; then echo "cgroup 根：$CG_ROOT"; else warn "普通用户拿不到 cgroup 根，将以 rlimit 模式运行"; fi

CGBOX="$(su -s /bin/sh "$OJ_USER" -c "'$ISOLATE_BIN' --print-cg-root" >/dev/null 2>&1 && echo 1 || echo 0)"
BOX_ID=9
INIT_ARGS="--box-id=$BOX_ID"
[ "$CGBOX" = "1" ] && INIT_ARGS="$INIT_ARGS --cg"
BOX_DIR="$(su -s /bin/sh "$OJ_USER" -c "'$ISOLATE_BIN' $INIT_ARGS --init" 2>/dev/null || true)"
if [ -z "$BOX_DIR" ]; then
  warn "普通用户创建沙箱失败（box 目录权限或 subuid/subgid 映射问题）"
else
  printf 'ok\n' > "$BOX_DIR/box/in.txt" 2>/dev/null || warn "无法写入 box 目录：$BOX_DIR/box"
  su -s /bin/sh "$OJ_USER" -c "'$ISOLATE_BIN' $INIT_ARGS --env=PATH=/usr/bin:/bin \
    --stdin=/box/in.txt --stdout=/box/out.txt --stderr=/box/err.txt --run -- /bin/sh -c 'cat /box/in.txt'" >/dev/null 2>&1 \
    && { OUT="$(cat "$BOX_DIR/box/out.txt" 2>/dev/null || true)"; [ "$OUT" = "ok" ] && echo "沙箱内运行验签通过（输出 $OUT）" || warn "沙箱验签输出异常：$OUT"; } \
    || warn "沙箱内运行失败，请检查 cgroup 与 box 目录权限"
  su -s /bin/sh "$OJ_USER" -c "'$ISOLATE_BIN' $INIT_ARGS --cleanup" >/dev/null 2>&1 || true
fi

log "完成"
cat <<EOF
isolate 安装完成（apt 源：$REPO_URI，套件：$SUITE）。接下来：
  1. 若 OJ 服务正在运行，进入「设置 → 判题执行方式」点「重新检测 isolate」，后端应变为 isolate 沙箱；
     没有运行则直接启动服务（./start-local.sh），启动横幅会显示「判题隔离 : isolate 沙箱已启用」。
  2. 判题后可在提交详情看到判题后端标记（isolate / local）。
  3. 卸载：sudo apt purge isolate，并删除 $SOURCE_FILE 与 $KEYRING_FILE；服务会自动回退本机进程。
EOF