#!/usr/bin/env bash
# 在 Linux / WSL 内构建并打包 OJqACM 桌面端：tar.gz、deb、rpm、AppImage。
# 用法：bash desktop/scripts/package-linux.sh
# 构建工具：Go 1.26+、gcc、pkg-config、libgtk-3-dev、libwebkit2gtk-4.1-dev、dpkg-deb、rpmbuild、curl。
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
DESKTOP="$(cd "$SCRIPT_DIR/.." && pwd)"
ROOT="$(cd "$DESKTOP/.." && pwd)"
BUILD="$DESKTOP/build"
BIN="$BUILD/bin"
DIST="$BUILD/dist"
STAGE="$(mktemp -d "${TMPDIR:-/tmp}/ojqacm-package.XXXXXX")"
trap '[ -n "${OJQ_KEEP_STAGE:-}" ] || rm -rf "$STAGE"' EXIT
TOOLS="${OJQ_TOOLS_DIR:-$ROOT/.work/tools}"
ARCH=amd64
RPMARCH=x86_64
APPIMAGETOOL_URL="https://ghproxy.sectl.cn/github.com/AppImage/AppImageKit/releases/download/continuous/appimagetool-x86_64.AppImage"

VERSION="$(sed -n 's/.*"productVersion"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$DESKTOP/wails.json" | head -n1)"
if [ -z "$VERSION" ]; then echo "无法从 wails.json 读取 productVersion" >&2; exit 1; fi
DEB_NAME="ojqacm_${VERSION}_$ARCH"
DEB_FILE="ojqacm_${VERSION}_$ARCH.deb"
RPM_FILE="ojqacm-$VERSION-1.$RPMARCH.rpm"

need() { command -v "$1" >/dev/null 2>&1 || { echo "缺少构建工具: $1" >&2; exit 1; }; }
need go
need pkg-config
need dpkg-deb
need rpmbuild
need curl
pkg-config --exists webkit2gtk-4.1 gtk+-3.0 || {
  echo "缺少 WebKitGTK 4.1 / GTK3 开发头文件。Debian/Ubuntu: sudo apt install libgtk-3-dev libwebkit2gtk-4.1-dev；Fedora: sudo dnf install gtk3-devel webkit2gtk4.1-devel" >&2
  exit 1
}

export GOPROXY="${GOPROXY:-https://goproxy.cn,direct}"
mkdir -p "$BIN" "$DIST" "$TOOLS"

echo "[1/6] 同步嵌入资源并构建 Linux 可执行文件"
(cd "$DESKTOP" && go run scripts/sync-public.go)
(cd "$DESKTOP" && go build -trimpath -buildvcs=false -tags "desktop,production,webkit2_41" -ldflags "-w -s" -o "$BIN/ojqacm" .)

SOURCE_TEXT="版权所有：Copyright (C) 2026 OJqACM SGAP
OJqACM $VERSION 对应源码说明
本软件按 GNU GPL v3（或更高版本）发布，完整许可证见同目录 LICENSE。
根据 GPLv3，分发本二进制时须提供对应源码。对应源码仓库：https://atomgit.com/sgap_guard/OJqACM
请从该仓库的发行页 / 与版本号对应的源码归档获取对应源码。
本分发包未捆绑任何编译器、解释器或 isolate。
"
stage_docs() {
  local d="$1"
  mkdir -p "$d"
  install -m 0644 "$ROOT/LICENSE" "$d/LICENSE"
  install -m 0644 "$ROOT/THIRD_PARTY_NOTICE" "$d/THIRD_PARTY_NOTICE"
  install -m 0644 "$ROOT/THIRD_PARTY_NOTICE_GO.md" "$d/THIRD_PARTY_NOTICE_GO.md"
  install -m 0644 "$ROOT/third-party.md" "$d/third-party.md"
  printf '%s' "$SOURCE_TEXT" > "$d/SOURCE.txt"
  chmod 0644 "$d/SOURCE.txt"
}

mkdir -p "$STAGE"

echo "[2/6] 生成 tar.gz"
TAR_DIR="$STAGE/tar/OJqACM-$VERSION-linux-$ARCH"
mkdir -p "$TAR_DIR"
install -m 0755 "$BIN/ojqacm" "$TAR_DIR/ojqacm"
install -m 0644 "$DESKTOP/packaging/linux/ojqacm.desktop" "$TAR_DIR/ojqacm.desktop"
install -m 0644 "$DESKTOP/build/appicon.png" "$TAR_DIR/ojqacm.png"
install -m 0644 "$DESKTOP/packaging/linux/README-linux.txt" "$TAR_DIR/README.txt"
stage_docs "$TAR_DIR"
tar -C "$STAGE/tar" -czf "$DIST/OJqACM-$VERSION-linux-$ARCH.tar.gz" "OJqACM-$VERSION-linux-$ARCH"

echo "[3/6] 生成 deb"
DEB_ROOT="$STAGE/deb/$DEB_NAME"
mkdir -p "$DEB_ROOT/DEBIAN" "$DEB_ROOT/usr/bin" "$DEB_ROOT/usr/share/applications" "$DEB_ROOT/usr/share/icons/hicolor/256x256/apps" "$DEB_ROOT/usr/share/doc/ojqacm"
install -m 0755 "$BIN/ojqacm" "$DEB_ROOT/usr/bin/ojqacm"
install -m 0644 "$DESKTOP/packaging/linux/ojqacm.desktop" "$DEB_ROOT/usr/share/applications/ojqacm.desktop"
install -m 0644 "$DESKTOP/build/appicon.png" "$DEB_ROOT/usr/share/icons/hicolor/256x256/apps/ojqacm.png"
stage_docs "$DEB_ROOT/usr/share/doc/ojqacm"
install -m 0644 "$DESKTOP/packaging/linux/README-linux.txt" "$DEB_ROOT/usr/share/doc/ojqacm/README.txt"
install -m 0644 "$DESKTOP/packaging/linux/copyright" "$DEB_ROOT/usr/share/doc/ojqacm/copyright"
INSTALLED_SIZE="$(du -sk "$DEB_ROOT/usr" | cut -f1)"
cat > "$DEB_ROOT/DEBIAN/control" <<EOF
Package: ojqacm
Version: $VERSION
Section: education
Priority: optional
Architecture: amd64
Maintainer: sgap_guard <2420606353@qq.com>
Installed-Size: $INSTALLED_SIZE
Depends: libgtk-3-0 | libgtk-3-0t64, libwebkit2gtk-4.1-0
Recommends: gcc | g++, python3
Homepage: https://atomgit.com/sgap_guard/OJqACM
Description: OJqACM local Online Judge desktop application
 A single-window desktop Online Judge built with Go and Wails.
 The HTTP service and frontend are embedded; compilers, interpreters
 and the isolate sandbox are provided by the system, not bundled.
EOF
chmod 0644 "$DEB_ROOT/DEBIAN/control"
dpkg-deb --root-owner-group --build "$DEB_ROOT" "$DIST/$DEB_FILE" >/dev/null

echo "[4/6] 生成 rpm"
RPM_TOP="$STAGE/rpm"
mkdir -p "$RPM_TOP/BUILD" "$RPM_TOP/RPMS" "$RPM_TOP/SOURCES" "$RPM_TOP/SPECS" "$RPM_TOP/SRPMS"
RPM_SRC="$RPM_TOP/src/ojqacm-$VERSION"
mkdir -p "$RPM_SRC"
install -m 0755 "$BIN/ojqacm" "$RPM_SRC/ojqacm"
install -m 0644 "$DESKTOP/packaging/linux/ojqacm.desktop" "$RPM_SRC/ojqacm.desktop"
install -m 0644 "$DESKTOP/build/appicon.png" "$RPM_SRC/ojqacm.png"
install -m 0644 "$DESKTOP/packaging/linux/README-linux.txt" "$RPM_SRC/README.txt"
stage_docs "$RPM_SRC"
install -m 0644 "$DESKTOP/packaging/linux/copyright" "$RPM_SRC/copyright"
tar -C "$RPM_TOP/src" -czf "$RPM_TOP/SOURCES/ojqacm-$VERSION.tar.gz" "ojqacm-$VERSION"
sed "s/@VERSION@/$VERSION/g" "$DESKTOP/packaging/linux/ojqacm.spec.in" > "$RPM_TOP/SPECS/ojqacm.spec"
rpmbuild -bb --define "_topdir $RPM_TOP" "$RPM_TOP/SPECS/ojqacm.spec" >/dev/null
cp "$RPM_TOP/RPMS/$RPMARCH/$RPM_FILE" "$DIST/$RPM_FILE"

echo "[5/6] 生成 AppImage"
APPDIR="$STAGE/AppDir"
mkdir -p "$APPDIR/usr/bin" "$APPDIR/usr/share/applications" "$APPDIR/usr/share/icons/hicolor/256x256/apps" "$APPDIR/usr/share/doc/ojqacm"
install -m 0755 "$BIN/ojqacm" "$APPDIR/usr/bin/ojqacm"
install -m 0644 "$DESKTOP/packaging/linux/ojqacm.desktop" "$APPDIR/usr/share/applications/ojqacm.desktop"
install -m 0644 "$DESKTOP/build/appicon.png" "$APPDIR/usr/share/icons/hicolor/256x256/apps/ojqacm.png"
stage_docs "$APPDIR/usr/share/doc/ojqacm"
install -m 0644 "$DESKTOP/packaging/linux/README-linux.txt" "$APPDIR/usr/share/doc/ojqacm/README.txt"
install -m 0644 "$DESKTOP/packaging/linux/copyright" "$APPDIR/usr/share/doc/ojqacm/copyright"
cp "$DESKTOP/packaging/linux/ojqacm.desktop" "$APPDIR/ojqacm.desktop"
cp "$DESKTOP/build/appicon.png" "$APPDIR/ojqacm.png"
ln -sf usr/bin/ojqacm "$APPDIR/AppRun"
TOOL="$TOOLS/appimagetool-x86_64.AppImage"
if [ -n "${APPIMAGETOOL:-}" ]; then TOOL="$APPIMAGETOOL"; fi
if [ ! -x "$TOOL" ]; then
  echo "下载 appimagetool: $APPIMAGETOOL_URL"
  curl -fL --retry 3 --connect-timeout 15 -o "$TOOL" "$APPIMAGETOOL_URL"
  chmod +x "$TOOL"
fi
ARCH=x86_64 APPIMAGE_EXTRACT_AND_RUN=1 "$TOOL" --no-appstream "$APPDIR" "$DIST/OJqACM-$VERSION-linux-x86_64.AppImage"

echo "[6/6] 生成校验和"
(cd "$DIST" && sha256sum "OJqACM-$VERSION-linux-$ARCH.tar.gz" "$DEB_FILE" "$RPM_FILE" "OJqACM-$VERSION-linux-x86_64.AppImage" > "SHA256SUMS-linux.txt")
echo "Linux 分发包已生成到 $DIST:"
ls -l "$DIST" | grep -E "tar.gz|deb|rpm|AppImage|SHA256SUMS-linux"
