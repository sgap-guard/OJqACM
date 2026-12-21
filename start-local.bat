@echo off
REM SPDX-License-Identifier: GPL-3.0-or-later
REM Copyright (C) SGAP
chcp 65001 >nul
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js not found. Install Node.js and make sure node is in PATH.
  pause
  exit /b 1
)

if not defined PORT set "PORT=28500"

echo Starting OJqACM ...
echo Listening on 127.0.0.1:%PORT% - this PC only.
echo Open http://localhost:%PORT%
echo Close this window or press Ctrl+C to stop; run stop.bat to stop ALL services.
echo.

node "%~dp0server.js"

echo.
echo Service stopped.
pause
