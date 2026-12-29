OJqACM 桌面端（Linux amd64）

运行依赖：GTK 3 与 WebKitGTK 4.1 运行库。
  Debian / Ubuntu：sudo apt install -y libgtk-3-0 libwebkit2gtk-4.1-0
  Fedora：        sudo dnf install -y gtk3 webkit2gtk4.1

直接运行：./ojqacm
数据目录：~/.config/OJqACM/data（可用 OJQ_DATA_DIR 覆盖）；WebView 缓存由 WebKitGTK 管理。
判题默认使用本机进程；Debian/Ubuntu 系检测到 isolate 且 cgroup 可用时自动使用 isolate 沙箱。
本包不捆绑编译器、解释器或 isolate，请在系统中自行安装（C/C++/Python 为必装）。

tar.gz 便携版可选桌面集成：
  mkdir -p ~/.local/bin ~/.local/share/applications ~/.local/share/icons/hicolor/256x256/apps
  cp ojqacm ~/.local/bin/
  cp ojqacm.desktop ~/.local/share/applications/
  cp ojqacm.png ~/.local/share/icons/hicolor/256x256/apps/

版权所有：Copyright (C) 2026 OJqACM SGAP
许可证：GNU GPL v3 或更高版本（GPL-3.0-or-later），见 LICENSE。
第三方组件与许可证原文见 THIRD_PARTY_NOTICE、THIRD_PARTY_NOTICE_GO.md 与 third-party.md。
对应源码获取方式见 SOURCE.txt。
