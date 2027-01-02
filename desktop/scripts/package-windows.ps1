# 在 Windows 构建并打包 OJqACM 桌面端：portable zip + NSIS 安装包。
# 用法（PowerShell）：powershell -NoProfile -ExecutionPolicy Bypass -File desktop\scripts\package-windows.ps1
#Requires -Version 5.1
$ErrorActionPreference = 'Continue'

$desktop = Split-Path -Parent $PSScriptRoot
$repo = Split-Path -Parent $desktop
$build = Join-Path $desktop 'build'
$bin = Join-Path $build 'bin'
$dist = Join-Path $build 'dist'
$installerDir = Join-Path $build 'windows\installer'
$licDir = Join-Path $installerDir 'licenses'
$packaging = Join-Path $desktop 'packaging\windows'

$wails = $env:WAILS_CLI
if (-not $wails) {
  $cmd = Get-Command wails -ErrorAction SilentlyContinue
  if ($cmd) { $wails = $cmd.Source }
}
if (-not $wails) {
  $candidate = Join-Path $repo '.work\go-bin\wails.exe'
  if (Test-Path $candidate) { $wails = $candidate }
}
if (-not $wails -or -not (Test-Path $wails)) { throw '未找到 wails CLI（可设置环境变量 WAILS_CLI 指向 wails.exe）' }

$nsis = Join-Path ${env:ProgramFiles(x86)} 'NSIS'
if (Test-Path $nsis) { $env:PATH = "$nsis;$env:PATH" }

$version = (Get-Content (Join-Path $desktop 'wails.json') -Raw -Encoding UTF8 | ConvertFrom-Json).info.productVersion
if (-not $version) { throw '无法从 wails.json 读取 productVersion' }
Write-Host "[1/5] 版本 $version，同步前端与种子数据"
Push-Location $desktop
try {
  & go run scripts/sync-public.go
  if ($LASTEXITCODE -ne 0) { throw 'sync-public 失败' }

  Write-Host '[2/5] 准备许可证与通知文件'
  New-Item -ItemType Directory -Force $licDir | Out-Null
  Copy-Item (Join-Path $repo 'LICENSE') (Join-Path $licDir 'LICENSE') -Force
  Copy-Item (Join-Path $repo 'THIRD_PARTY_NOTICE') (Join-Path $licDir 'THIRD_PARTY_NOTICE') -Force
  Copy-Item (Join-Path $repo 'THIRD_PARTY_NOTICE_GO.md') (Join-Path $licDir 'THIRD_PARTY_NOTICE_GO.md') -Force
  Copy-Item (Join-Path $repo 'third-party.md') (Join-Path $licDir 'third-party.md') -Force
  Copy-Item (Join-Path $packaging 'README-portable.txt') (Join-Path $licDir 'README.txt') -Force
  $sourceText = @"
版权所有：Copyright (C) 2026 OJqACM SGAP
OJqACM $version 对应源码说明
本软件按 GNU GPL v3（或更高版本）发布，完整许可证见同目录 LICENSE。
根据 GPLv3，分发本二进制时须提供对应源码。对应源码仓库：https://atomgit.com/sgap_guard/OJqACM
请从该仓库的发行页 / 与版本号对应的源码归档获取对应源码。
本分发包未捆绑任何编译器、解释器或 isolate。
"@
  Set-Content -Path (Join-Path $licDir 'SOURCE.txt') -Value $sourceText -Encoding UTF8
  Copy-Item (Join-Path $repo 'LICENSE') (Join-Path $installerDir 'license.txt') -Force

  Write-Host '[2.5/5] 构建 update.exe'
  $env:GOCACHE = Join-Path $repo '.work\go-cache'
  $env:GOTMPDIR = Join-Path $repo '.work\go-tmp'
  $env:GOTELEMETRY = 'off'
  New-Item -ItemType Directory -Force $env:GOCACHE, $env:GOTMPDIR, $bin | Out-Null
  & go build -trimpath -ldflags '-s -w' -o (Join-Path $bin 'update.exe') ./cmd/update
  if ($LASTEXITCODE -ne 0) { throw 'update.exe 构建失败' }

  Write-Host '[3/5] wails build -nsis（生成 OJqACM.exe 与 NSIS 安装包）'
  $env:OJQ_DATA_DIR = Join-Path $build 'build-data'
  New-Item -ItemType Directory -Force $env:OJQ_DATA_DIR | Out-Null
  & $wails build -nsis -installscope user -webview2 download
  if ($LASTEXITCODE -ne 0) { throw 'wails build 失败' }
}
finally {
  Pop-Location
}

$exe = Join-Path $bin 'OJqACM.exe'
if (-not (Test-Path $exe)) { throw "未找到构建产物 $exe" }
$installer = Get-ChildItem $bin -Filter '*installer*.exe' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $installer) { throw '未找到 NSIS 安装包（build\bin\*installer*.exe）' }

New-Item -ItemType Directory -Force $dist | Out-Null

Write-Host '[4/5] 生成 portable zip'
$stageRoot = Join-Path $build 'staging\windows'
if (Test-Path $stageRoot) { Remove-Item -Recurse -Force $stageRoot }
$stageDir = Join-Path $stageRoot "OJqACM-$version-windows-amd64-portable"
New-Item -ItemType Directory -Force $stageDir | Out-Null
Copy-Item $exe (Join-Path $stageDir 'OJqACM.exe') -Force
Copy-Item (Join-Path $bin 'update.exe') (Join-Path $stageDir 'update.exe') -Force
Copy-Item (Join-Path $repo 'LICENSE') (Join-Path $stageDir 'LICENSE') -Force
Copy-Item (Join-Path $repo 'THIRD_PARTY_NOTICE') (Join-Path $stageDir 'THIRD_PARTY_NOTICE') -Force
Copy-Item (Join-Path $repo 'THIRD_PARTY_NOTICE_GO.md') (Join-Path $stageDir 'THIRD_PARTY_NOTICE_GO.md') -Force
Copy-Item (Join-Path $repo 'third-party.md') (Join-Path $stageDir 'third-party.md') -Force
Copy-Item (Join-Path $packaging 'README-portable.txt') (Join-Path $stageDir 'README.txt') -Force
Copy-Item (Join-Path $licDir 'SOURCE.txt') (Join-Path $stageDir 'SOURCE.txt') -Force
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = Join-Path $dist "OJqACM-$version-windows-amd64-portable.zip"
if (Test-Path $zip) { Remove-Item -Force $zip }
[System.IO.Compression.ZipFile]::CreateFromDirectory($stageRoot, $zip, [System.IO.Compression.CompressionLevel]::Optimal, $false)

Write-Host '[5/5] 归档 NSIS 安装包并生成校验和'
$setup = Join-Path $dist "OJqACM-$version-windows-amd64-setup.exe"
Copy-Item $installer.FullName $setup -Force
$hash = Get-FileHash -Algorithm SHA256 -Path $zip, $setup | ForEach-Object { "{0}  {1}" -f $_.Hash.ToLower(), (Split-Path $_.Path -Leaf) }
Set-Content -Path (Join-Path $dist 'SHA256SUMS-windows.txt') -Value $hash -Encoding ASCII
Write-Host "Windows 分发包已生成到 $($dist):"
Get-ChildItem $dist -Filter '*windows*' | Select-Object Name, Length
