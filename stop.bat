@echo off
REM SPDX-License-Identifier: GPL-3.0-or-later
REM Copyright (C) SGAP
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo Stopping ALL OJqACM services (all instances, all ports) ...
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0stop.ps1"
set "RC=%ERRORLEVEL%"

if not "%RC%"=="0" (
  echo.
  echo Stop failed with code %RC%. Please run this script as Administrator.
)
echo.
pause
