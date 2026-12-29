OJqACM 桌面端（Windows amd64 便携版）

运行：解压后双击 OJqACM.exe（需要 Windows 10/11 x64）。
WebView2 Runtime：Windows 11 自带；Windows 10 若缺失，请安装 Microsoft Edge WebView2 Runtime（NSIS 安装包会自动处理）。
数据目录：%APPDATA%\OJqACM\data（可用 OJQ_DATA_DIR 覆盖）；WebView 缓存：%APPDATA%\OJqACM\webview。
判题默认使用本机编译器；如需 WSL2 isolate 沙箱，需自行安装 WSL2 与 isolate，并设置环境变量 OJQ_SANDBOX=wsl。
本包不捆绑编译器、解释器或 isolate。

版权所有：Copyright (C) 2026 OJqACM SGAP
许可证：GNU GPL v3 或更高版本（GPL-3.0-or-later），见 LICENSE。
第三方组件与许可证原文见 THIRD_PARTY_NOTICE、THIRD_PARTY_NOTICE_GO.md 与 third-party.md。
对应源码获取方式见 SOURCE.txt。
