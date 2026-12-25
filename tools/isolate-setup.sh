#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) SGAP
# OJqACM · Linux（Debian / Ubuntu）判题沙箱（isolate）安装脚本
#
# 支持范围：仅 Debian / Ubuntu 系（apt 与 Debian 包布局）。Fedora、Arch、RHEL 等
# 其他发行版没有本项目支持的 isolate 安装路径，判题使用本机进程；脚本会明确拒绝。
#
# 用法：
#   bash tools/isolate-setup.sh                    # 普通用户运行，脚本自动通过 sudo 提权
#   bash tools/isolate-setup.sh --detect           # 只检测发行版 / 源套件 / isolate 状态，不安装
#   bash tools/isolate-setup.sh --repair           # 不重装，只修复普通用户执行权限并验签
#   sudo OJ_USER=alice bash tools/isolate-setup.sh # root shell 下显式指定要验签的普通用户
#   sudo ISOLATE_SUITE=noble-isolate bash tools/isolate-setup.sh  # 手动指定 apt 源套件
#
# WSL（用户模型与普通 Ubuntu 相同）：
#   - 普通用户直接运行本脚本即可，脚本会自动 sudo；
#   - 只有确实需要 root shell 时才 sudo su / sudo -i；安装/修复仍应显式传
#     OJ_USER=<普通用户>，或退出 root 后以普通用户运行；
#   - WSL 登录就是 root：不需要 adduser，按 README 3.0.5 手动四步安装 isolate。
#
# 安装方式与 README 第 12.3 节保持一致：使用 isolate 官方 Debian 仓库（www.ucw.cz），
# 不再从源码编译。步骤：
#   0. 非 root 时自动通过 sudo 重新执行（保留 OJ_USER / ISOLATE_SUITE）
#   1. 先安装 ca-certificates，再安装 curl / acl
#   2. 导入签名 key 到 /etc/apt/keyrings/isolate.asc
#   3. 自动检测发行版（/etc/os-release）并写入 /etc/apt/sources.list.d/isolate.sources
#      已知：Ubuntu 22.04 jammy / 24.04 noble / 26.04 resolute；
#            Debian 12 bookworm / 13 trixie；其他代号探测仓库同名套件，缺失时按版本就近兜底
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

# WSL 只增加提示，不改变 Debian / Ubuntu 的安装与授权逻辑。
is_wsl() {
  [ -n "${WSL_DISTRO_NAME:-}" ] && return 0
  [ -r /proc/version ] && grep -qiE 'microsoft|wsl' /proc/version
}

print_wsl_hint() {
  is_wsl || return 0
  printf '\n[WSL 提示] 检测到 WSL（%s），按普通 Debian/Ubuntu 操作即可。\n' "${WSL_DISTRO_NAME:-未知发行版}"
  printf '  普通用户直接运行本脚本，脚本会自动 sudo；不要把 OJ_USER 设为 root。\n'
  printf '  如果当前是 root（例如执行过 sudo su），请退出 root 后运行，或显式：sudo OJ_USER=<普通用户名> bash tools/isolate-setup.sh。\n'
  printf '  如果 WSL 登录就是 root：不需要 adduser，按 README 3.0.5 手动四步安装 isolate。\n'
}

# ---------- 发行版自动检测 ----------
# 官方仓库的套件按发行版代号命名（jammy-isolate / noble-isolate / ...）。
# 先读 /etc/os-release，按已知代号映射；未知代号探测仓库是否存在同名套件；
# 再按发行版版本号精确匹配；最后在同一发行版家族里选“不高于当前版本的最新 LTS”兜底。
OS_RELEASE_FILE="${OJ_OS_RELEASE:-/etc/os-release}"
OS_ID=""; OS_LIKE=""; OS_VERSION=""; OS_CODENAME=""; OS_PRETTY=""
SUITE_KNOWN="jammy noble resolute bookworm trixie"
SUITE_TABLE="ubuntu:22.04:jammy-isolate ubuntu:24.04:noble-isolate ubuntu:26.04:resolute-isolate debian:12:bookworm-isolate debian:13:trixie-isolate"
# Debian / Ubuntu 及常见衍生版的 os-release ID；未列入的衍生版再用
# /etc/debian_version + dpkg 兜底。README 对外仍只写 Debian / Ubuntu 系。
DEBIAN_IDS="debian ubuntu kubuntu lubuntu xubuntu ubuntukylin ubuntu-kylin \
ubuntustudio ubuntumate ubuntubudgie ubuntucinnamon linuxmint lmde \
kali devuan deepin uos openkylin kylin neokylin nf founder zhongkefangde \
pop elementary zorin mx parrot raspbian"

read_os_release() {
  OS_ID=""; OS_LIKE=""; OS_VERSION=""; OS_CODENAME=""; OS_PRETTY=""
  [ -r "$OS_RELEASE_FILE" ] || return 0
  local line key val ubuntu_cn=""
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in
      ''|'#'*) continue ;;
      *=*) ;;
      *) continue ;;
    esac
    key="${line%%=*}"
    val="${line#*=}"
    val="${val%\"}"; val="${val#\"}"
    val="${val%\'}"; val="${val#\'}"
    case "$key" in
      ID) OS_ID="$val" ;;
      ID_LIKE) OS_LIKE="$val" ;;
      VERSION_ID) OS_VERSION="$val" ;;
      VERSION_CODENAME) OS_CODENAME="$val" ;;
      UBUNTU_CODENAME) ubuntu_cn="$val" ;;
      PRETTY_NAME) OS_PRETTY="$val" ;;
    esac
  done < "$OS_RELEASE_FILE"
  [ -n "$ubuntu_cn" ] && OS_CODENAME="$ubuntu_cn"
  return 0
}

# 本项目 Linux 沙箱只面向 Debian / Ubuntu 系：isolate 官方只提供 Debian 包与 apt 仓库，
# Debian 包的 4754 root:isolate、/etc/isolate 与 /etc/subuid 布局也都依赖 dpkg/apt。
# Fedora 的 dnf 源没有 IOI isolate（只有无关的 rubygem-isolate），因此不做 Fedora 安装路径。
is_debian_family() {
  local id_lc like_lc item
  id_lc="$(printf '%s' "$OS_ID" | tr '[:upper:]' '[:lower:]')"
  like_lc="$(printf '%s' "$OS_LIKE" | tr '[:upper:]' '[:lower:]')"

  for item in $DEBIAN_IDS; do
    [ "$id_lc" = "$item" ] && return 0
  done
  case " $like_lc " in
    *" debian "*|*" ubuntu "*) return 0 ;;
  esac

  # 兜底：真实 os-release 且系统带 Debian 的 /etc/debian_version + dpkg。
  # 这样即使衍生版 ID 不在列表里、也没写 ID_LIKE，仍能识别为 Debian 系。
  if [ -z "${OJ_OS_RELEASE:-}" ] && [ -r /etc/debian_version ] && command -v dpkg >/dev/null 2>&1; then
    return 0
  fi
  return 1
}

suite_known() {
  case " $SUITE_KNOWN " in
    *" $1 "*) return 0 ;;
  esac
  return 1
}

suite_exists() {
  local suite="$1"
  command -v curl >/dev/null 2>&1 || return 2
  if curl -fs --max-time 10 -o /dev/null "${REPO_URI}dists/${suite}/Release"; then
    return 0
  fi
  return 1
}

pick_closest_suite() {
  local base="$1" ver="$2" item b rest v s best="" best_ver=""
  command -v dpkg >/dev/null 2>&1 || return 0
  for item in $SUITE_TABLE; do
    b="${item%%:*}"; rest="${item#*:}"; v="${rest%%:*}"; s="${rest##*:}"
    [ "$b" = "$base" ] || continue
    if dpkg --compare-versions "$v" le "$ver" 2>/dev/null; then
      if [ -z "$best_ver" ] || dpkg --compare-versions "$v" gt "$best_ver" 2>/dev/null; then
        best="$s"; best_ver="$v"
      fi
    fi
  done
  printf '%s' "$best"
}

detect_suite() {
  SUITE=""; SUITE_REASON=""
  if [ -n "${ISOLATE_SUITE:-}" ]; then
    SUITE="$ISOLATE_SUITE"; SUITE_REASON="手动指定 ISOLATE_SUITE"; return 0
  fi
  local cn="$OS_CODENAME"
  if [ -n "$cn" ]; then
    if suite_known "$cn"; then
      SUITE="${cn}-isolate"; SUITE_REASON="发行版代号 ${cn}"; return 0
    fi
    local rc
    if suite_exists "${cn}-isolate"; then rc=0; else rc=$?; fi
    if [ "$rc" -eq 0 ]; then
      SUITE="${cn}-isolate"; SUITE_REASON="仓库中存在 ${cn}-isolate"; return 0
    fi
  fi
  local base_id=""
  case "$OS_ID" in ubuntu|debian) base_id="$OS_ID" ;; esac
  if [ -z "$base_id" ]; then
    case " $OS_LIKE " in
      *" ubuntu "*) base_id="ubuntu" ;;
      *" debian "*) base_id="debian" ;;
    esac
  fi
  # Debian 衍生版：优先按 ID 映射；未写 ID_LIKE 的也归入 Debian 家族。
  if [ -z "$base_id" ] && is_debian_family; then
    case "$(printf '%s' "$OS_ID" | tr '[:upper:]' '[:lower:]')" in
      ubuntu|kubuntu|lubuntu|xubuntu|ubuntukylin|ubuntu-kylin|ubuntustudio|ubuntumate|ubuntubudgie|ubuntucinnamon|linuxmint|pop|elementary|zorin)
        base_id="ubuntu" ;;
      *) base_id="debian" ;;
    esac
  fi
  local suite_version="$OS_VERSION"
  # Deepin / UOS / Kali 等衍生版的 VERSION_ID 是自己的版本号，不是 Debian 版本号；
  # 真实系统优先用 /etc/debian_version 选对应的 Debian 套件。
  if [ "$base_id" = "debian" ] && [ -z "${OJ_OS_RELEASE:-}" ] && [ -r /etc/debian_version ]; then
    local dv
    dv="$(head -n 1 /etc/debian_version 2>/dev/null | cut -d. -f1 | tr -dc '0-9')"
    [ -n "$dv" ] && suite_version="$dv"
  fi
  if [ -n "$base_id" ] && [ -n "$suite_version" ]; then
    local item b rest v s
    for item in $SUITE_TABLE; do
      b="${item%%:*}"; rest="${item#*:}"; v="${rest%%:*}"; s="${rest##*:}"
      [ "$b" = "$base_id" ] || continue
      case "$suite_version" in
        "$v"|"$v".*) SUITE="$s"; SUITE_REASON="按 ${base_id} ${suite_version} 版本匹配"; return 0 ;;
      esac
    done
    local near=""
    near="$(pick_closest_suite "$base_id" "$suite_version")"
    if [ -n "$near" ]; then
      SUITE="$near"; SUITE_REASON="无 ${suite_version} 专用套件，按版本就近选择较低 LTS"; return 0
    fi
  fi
  return 1
}

print_isolate_status() {
  local bin=""
  for p in /usr/bin/isolate /usr/local/bin/isolate /usr/local/sbin/isolate; do
    if [ -e "$p" ]; then bin="$p"; break; fi
  done
  [ -n "$bin" ] || bin="$(command -v isolate 2>/dev/null || true)"
  if [ -n "$bin" ]; then
    printf 'isolate   : %s（%s）\n' "$bin" "$(stat -c '%a %U:%G' "$bin" 2>/dev/null || echo '权限未知')"
    local vout=""
    if vout="$("$bin" --version 2>&1)"; then
      printf '普通用户  : 可执行（%s）\n' "${vout%%$'\n'*}"
    else
      printf '普通用户  : 不可执行（需 setuid / isolate 组或 ACL；安装脚本会修复授权）\n'
    fi
  else
    printf 'isolate   : 未安装\n'
  fi
}

print_detect() {
  printf '系统      : %s\n' "${OS_PRETTY:-未知}（id=${OS_ID:-?}, version=${OS_VERSION:-?}, codename=${OS_CODENAME:-?}）"
  if is_wsl; then
    printf 'WSL       : 是（%s；用户模型与普通 Ubuntu 相同）\n' "${WSL_DISTRO_NAME:-未知发行版}"
  else
    printf 'WSL       : 否\n'
  fi
  printf '当前用户  : %s（uid=%s）\n' "$(id -un 2>/dev/null || echo '未知')" "$(id -u 2>/dev/null || echo '?')"
  if ! is_debian_family; then
    printf '支持范围  : 仅 Debian / Ubuntu 系（apt 源）\n'
    printf '当前系统  : %s 不在支持范围，判题请用本机进程（无需 isolate）\n' "${OS_PRETTY:-${OS_ID:-未知系统}}"
    print_isolate_status
    return 0
  fi
  printf '发行版家族: Debian / Ubuntu 系（含 Debian 衍生版）\n'
  if detect_suite; then
    printf '源套件    : %s（%s）\n' "$SUITE" "$SUITE_REASON"
    local rc=0
    if suite_exists "$SUITE"; then rc=0; else rc=$?; fi
    case "$rc" in
      0) printf '仓库检查  : dists/%s/Release 存在\n' "$SUITE" ;;
      1) printf '仓库检查  : dists/%s/Release 不存在（请确认套件名）\n' "$SUITE" ;;
      *) printf '仓库检查  : 跳过（未安装 curl）\n' ;;
    esac
  else
    printf '源套件    : 未匹配（已知：%s）\n' "$SUITE_KNOWN"
    printf '处理建议  : ISOLATE_SUITE=<套件> 手动指定，例如 ISOLATE_SUITE=noble-isolate\n'
  fi
  print_isolate_status
  printf '提示      : 正式安装运行 bash tools/isolate-setup.sh；权限修复运行 bash tools/isolate-setup.sh --repair\n'
  print_wsl_hint
}

usage() {
  cat <<'EOF'
用法: bash tools/isolate-setup.sh [--detect|--repair]

  --detect       只检测系统、源套件与 isolate 状态，不安装、不需要 root
  --repair       不重装 isolate，只重新授权当前普通用户/服务用户并验签
  -h, --help     显示本帮助

支持范围:
  仅 Debian / Ubuntu 系（apt 源）。Fedora / Arch / RHEL 等其他发行版
  没有本项目支持的 isolate 安装路径，请直接使用本机进程判题。

WSL:
  WSL 按普通 Debian / Ubuntu 操作：普通用户直接运行本脚本，脚本会自动 sudo。
  如果某些 WSL 只能用 sudo su 取得 root，可用它执行系统级安装；但不要设置
  OJ_USER=root，安装/修复时请传 OJ_USER=<普通用户名>，或 exit 后以普通用户运行。
  WSL 登录就是 root 时：不需要 adduser，按 README 3.0.5 手动四步安装 isolate。

环境变量:
  OJ_USER=<用户>         要授权执行 isolate 的普通用户（默认自动取当前普通用户）
  ISOLATE_SUITE=<套件>   手动指定 apt 源套件（如 noble-isolate）
  OJ_OS_RELEASE=<文件>   测试用，替换 /etc/os-release
EOF
}

MODE="install"
for arg in "$@"; do
  case "$arg" in
    --detect|--check|detect) MODE="detect" ;;
    --repair|repair) MODE="repair" ;;
    -h|--help|help) usage; exit 0 ;;
    *) warn "忽略未知参数：$arg" ;;
  esac
done

read_os_release
if [ "$MODE" = "detect" ]; then
  print_detect
  exit 0
fi

# 非 Debian / Ubuntu 系直接停止：本项目不提供 Fedora / Arch / RHEL 等发行版的
# isolate 安装路径（Fedora 的 dnf 源没有 IOI isolate），避免误装或装到半套。
if ! is_debian_family; then
  die "本项目 Linux 沙箱仅支持 Debian / Ubuntu 系（apt 源）；当前系统：${OS_PRETTY:-${OS_ID:-未知系统}}。其他发行版请使用本机进程判题（无需 isolate），详见 README 12.3。"
fi

SCRIPT_PATH="$(readlink -f "$0" 2>/dev/null || printf '%s' "$0")"

# 普通用户运行时先记录当前用户名，显式传给 sudo，避免 sudoers 的 env_reset 丢失；
# 已经显式设置 OJ_USER 时优先使用。此规则与 README 12.3 的 5a/5b 一致。
if [ "$(id -u)" -ne 0 ] && [ -z "${OJ_USER:-}" ]; then
  OJ_USER="$(id -un 2>/dev/null || logname 2>/dev/null || true)"
fi

# ---------- 0. 自动提权 ----------
# 普通用户直接运行脚本时，自动用 sudo 重新执行自己；显式传递 OJ_USER / ISOLATE_SUITE，
# 避免 sudoers 的 env_reset 丢掉参数。已经是 root 时直接继续。
if [ "$(id -u)" -ne 0 ]; then
  log "当前不是 root，正在通过 sudo 重新执行（会提示输入密码）"
  command -v sudo >/dev/null 2>&1 || die "未找到 sudo：请改用 root 执行，或安装 sudo 后重试"
  if ! sudo env OJ_USER="${OJ_USER:-}" ISOLATE_SUITE="${ISOLATE_SUITE:-}" OJ_OS_RELEASE="${OJ_OS_RELEASE:-}" bash "$SCRIPT_PATH" "$@"; then
    die "提权失败：请确认当前用户有 sudo 权限，或直接执行 sudo bash tools/isolate-setup.sh"
  fi
  exit 0
fi

# 目标普通用户：OJ_USER > sudo 调用者 > SUDO_UID > logname > id -un
OJ_USER="${OJ_USER:-${SUDO_USER:-}}"
if [ -z "$OJ_USER" ] && [ -n "${SUDO_UID:-}" ]; then
  OJ_USER="$(getent passwd "$SUDO_UID" 2>/dev/null | cut -d: -f1)"
fi
[ -n "$OJ_USER" ] || OJ_USER="$(logname 2>/dev/null || true)"
[ -n "$OJ_USER" ] || OJ_USER="$(id -un 2>/dev/null || true)"
[ -n "$OJ_USER" ] || die "无法判断要验签的用户，请显式指定：sudo OJ_USER=<用户名> bash tools/isolate-setup.sh"
id "$OJ_USER" >/dev/null 2>&1 || die "用户不存在：$OJ_USER"
if [ "$OJ_USER" = "root" ]; then
  if is_wsl; then print_wsl_hint; fi
  die "目标用户被解析为 root。请用 sudo OJ_USER=<运行 OJ 的普通用户名> bash tools/isolate-setup.sh [--repair]，或直接用普通用户运行脚本；root 目标不会解决普通用户权限问题。"
fi
log "目标用户：$OJ_USER（服务用该账号运行，也是沙箱的执行者）"

if [ "$MODE" = "install" ]; then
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

# ---------- 2. 发行版与源套件（自动检测） ----------
read_os_release
ARCH="$(dpkg --print-architecture 2>/dev/null || echo amd64)"

if detect_suite; then
  log "检测到 ${OS_PRETTY:-${OS_ID:-未知} ${OS_VERSION:-}}（id=${OS_ID:-?}, codename=${OS_CODENAME:-?}），源套件：$SUITE（$SUITE_REASON）"
  case "$SUITE_REASON" in
    *"就近"*) warn "官方仓库没有该系统版本的专用套件，已选择较低 LTS 套件 $SUITE；如遇依赖问题请用 ISOLATE_SUITE=<套件> 手动指定" ;;
  esac
else
  die "无法为「${OS_PRETTY:-${OS_ID:-未知系统}}」确定 isolate 源套件。已检测：id=${OS_ID:-?}, version=${OS_VERSION:-?}, codename=${OS_CODENAME:-?}；已知套件：$SUITE_KNOWN。请用 ISOLATE_SUITE=<套件> 手动指定（例如 ISOLATE_SUITE=noble-isolate）。"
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

fi

ISOLATE_BIN="$(command -v isolate || true)"
[ -n "$ISOLATE_BIN" ] || die "未找到 isolate：若尚未安装，先运行 bash tools/isolate-setup.sh；若已安装但不在 PATH，请检查 /usr/bin/isolate"
ISOLATE_BIN="$(readlink -f "$ISOLATE_BIN")"
SUITE="${SUITE:-已安装的 isolate 包}"
log "isolate 路径：$ISOLATE_BIN（权限 $(stat -c '%a %U:%G' "$ISOLATE_BIN")）"

if [ "$MODE" = "repair" ] && ! command -v setfacl >/dev/null 2>&1; then
  log "修复权限需要 acl 包，正在安装"
  apt-get update -y >/dev/null 2>&1 || warn "apt-get update 失败，继续尝试安装 acl"
  apt-get install -y acl || warn "acl 安装失败，将只依赖 isolate 组授权"
fi

# ---------- 5.5 授权普通用户执行 isolate ----------
# Debian/Ubuntu 包把 isolate 装成 4754 root:isolate（setuid root，只有 root 与 isolate 组
# 可执行）。普通用户默认不在 isolate 组、也没有 ACL，直接执行会报 “权限不够”。
# 这里同时做两件事，缺一不可；与 README 12.3 的 5a/5b 命令保持一致：
#   - setfacl -m u:<user>:r-x：立即生效，适合已经在运行 OJ 服务的窗口（5a）；
#   - usermod -aG isolate <user>：随 apt 升级保留，但需要重新登录 / 新终端才生效（5b）。
log "授权 $OJ_USER 执行 isolate"
FILE_MODE="$(stat -c '%a' "$ISOLATE_BIN")"
OWNER="$(stat -c '%U:%G' "$ISOLATE_BIN")"
case "$FILE_MODE" in
  4???) : ;;
  *)
    warn "isolate 当前权限为 $FILE_MODE $OWNER，缺少 setuid 位；恢复为包默认的 4754 root:isolate"
    chown root:isolate "$ISOLATE_BIN" 2>/dev/null || chown root:root "$ISOLATE_BIN" || true
    chmod 4754 "$ISOLATE_BIN" || warn "设置 setuid 位失败，请手动执行：sudo chown root:isolate $ISOLATE_BIN && sudo chmod 4754 $ISOLATE_BIN"
    ;;
esac
echo "isolate 权限：$(stat -c '%a %U:%G' "$ISOLATE_BIN")（4754 = setuid root + isolate 组可执行）"

if command -v setfacl >/dev/null 2>&1; then
  if setfacl -m "u:${OJ_USER}:r-x" "$ISOLATE_BIN"; then
    echo "已为 $OJ_USER 设置 ACL（5a，无需重新登录，立即生效）"
  else
    warn "设置 ACL 失败，请手动执行：sudo setfacl -m u:${OJ_USER}:r-x $ISOLATE_BIN"
  fi
else
  warn "未找到 setfacl（acl 包），只能依赖 isolate 组授权，请重新登录后使用"
fi

if getent group isolate >/dev/null 2>&1; then
  if id -nG "$OJ_USER" | tr ' ' '\n' | grep -qx isolate; then
    echo "$OJ_USER 已在 isolate 组"
  elif usermod -aG isolate "$OJ_USER"; then
    echo "已把 $OJ_USER 加入 isolate 组（5b，重新登录后生效）"
  else
    warn "加入 isolate 组失败，请手动执行：sudo usermod -aG isolate $OJ_USER"
  fi
else
  warn "系统里没有 isolate 组，跳过组授权；将只依赖 ACL"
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
if [ -z "$BOX_DIR" ] && [ "$CGBOX" = "1" ]; then
  warn "cgroup 模式创建沙箱失败，改用 rlimit 模式重试（不影响隔离，内存限额精度略低）"
  INIT_ARGS="--box-id=$BOX_ID"
  BOX_DIR="$(su -s /bin/sh "$OJ_USER" -c "'$ISOLATE_BIN' $INIT_ARGS --init" 2>/dev/null || true)"
fi
if [ -z "$BOX_DIR" ]; then
  die "普通用户 $OJ_USER 仍无法创建 isolate 沙箱。请以该用户运行 'bash tools/isolate-setup.sh --detect' 查看状态；修复权限用 'sudo OJ_USER=$OJ_USER bash tools/isolate-setup.sh --repair'；若该账户没有 sudo，请改用本机进程判题（无需 isolate）。"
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
  3. 若仍提示普通用户没有权限：运行 sudo OJ_USER=$OJ_USER bash tools/isolate-setup.sh --repair；没有 sudo 权限时改用本机进程判题。
  4. 卸载：sudo apt purge isolate，并删除 $SOURCE_FILE 与 $KEYRING_FILE；服务会自动回退本机进程。
EOF