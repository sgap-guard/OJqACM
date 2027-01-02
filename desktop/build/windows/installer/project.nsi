Unicode true

## OJqACM 自定义 NSIS 安装包脚本（Wails v2 本地模板覆盖）
## 安装范围：user（无需管理员，安装到 %LOCALAPPDATA%\Programs\OJqACM）或 machine（默认 admin）。

!define INFO_PROJECTNAME    "OJqACM"
!define INFO_COMPANYNAME    "SGAP"
!define INFO_PRODUCTNAME    "OJqACM"
!define INFO_PRODUCTVERSION "1.5.5-alpha1"
!define INFO_PRODUCTVERSION_NUMERIC "1.5.5.0"
!define INFO_COPYRIGHT      "Copyright (C) 2026 OJqACM SGAP"
!define PRODUCT_EXECUTABLE  "OJqACM.exe"
!define UNINST_KEY_NAME     "OJqACM"

!include "wails_tools.nsh"

VIProductVersion "${INFO_PRODUCTVERSION_NUMERIC}"
VIFileVersion    "${INFO_PRODUCTVERSION_NUMERIC}"

VIAddVersionKey "CompanyName"     "${INFO_COMPANYNAME}"
VIAddVersionKey "FileDescription" "${INFO_PRODUCTNAME} Installer"
VIAddVersionKey "ProductVersion"  "${INFO_PRODUCTVERSION}"
VIAddVersionKey "FileVersion"     "${INFO_PRODUCTVERSION}"
VIAddVersionKey "LegalCopyright"  "${INFO_COPYRIGHT}"
VIAddVersionKey "ProductName"     "${INFO_PRODUCTNAME}"

ManifestDPIAware true

!include "MUI.nsh"

!define MUI_ICON "..\icon.ico"
!define MUI_UNICON "..\icon.ico"
!define MUI_FINISHPAGE_NOAUTOCLOSE
!define MUI_ABORTWARNING

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "license.txt"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

Name "${INFO_PRODUCTNAME}"
OutFile "..\..\bin\${INFO_PROJECTNAME}-${ARCH}-installer.exe"
!ifdef WAILS_INSTALL_SCOPE
  !if "${WAILS_INSTALL_SCOPE}" == "user"
    InstallDir "$LOCALAPPDATA\Programs\${INFO_PRODUCTNAME}"
  !else
    InstallDir "$PROGRAMFILES64\${INFO_COMPANYNAME}\${INFO_PRODUCTNAME}"
  !endif
!else
  InstallDir "$PROGRAMFILES64\${INFO_COMPANYNAME}\${INFO_PRODUCTNAME}"
!endif
ShowInstDetails show

Function .onInit
   !insertmacro wails.checkArchitecture
FunctionEnd

Section
    !insertmacro wails.setShellContext
    !insertmacro wails.webview2runtime

    SetOutPath $INSTDIR
    !insertmacro wails.files

    SetOutPath "$INSTDIR\licenses"
    File "licenses\LICENSE"
    File "licenses\THIRD_PARTY_NOTICE"
    File "licenses\THIRD_PARTY_NOTICE_GO.md"
    File "licenses\third-party.md"
    File "licenses\SOURCE.txt"
    SetOutPath $INSTDIR
    File "licenses\README.txt"
    File "..\..\bin\update.exe"

    !insertmacro wails.associateFiles
    !insertmacro wails.associateCustomProtocols
    !insertmacro wails.writeUninstaller
SectionEnd

Section "开始菜单快捷方式" SEC_STARTMENU
    CreateShortcut "$SMPROGRAMS\${INFO_PRODUCTNAME}.lnk" "$INSTDIR\${PRODUCT_EXECUTABLE}"
SectionEnd

Section "桌面快捷方式" SEC_DESKTOP
    CreateShortCut "$DESKTOP\${INFO_PRODUCTNAME}.lnk" "$INSTDIR\${PRODUCT_EXECUTABLE}"
SectionEnd

Section "uninstall"
    !insertmacro wails.setShellContext

    RMDir /r $INSTDIR
    Delete "$SMPROGRAMS\${INFO_PRODUCTNAME}.lnk"
    Delete "$DESKTOP\${INFO_PRODUCTNAME}.lnk"

    !insertmacro wails.unassociateFiles
    !insertmacro wails.unassociateCustomProtocols
    !insertmacro wails.deleteUninstaller
SectionEnd
