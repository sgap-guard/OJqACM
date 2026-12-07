# 停止全部 OJqACM 服务：所有实例、所有端口
# 由 stop.bat 和 Git Bash 下的 stop.sh 调用，也可直接运行：
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\stop.ps1

$ErrorActionPreference = 'SilentlyContinue'
$root = (Resolve-Path -LiteralPath $PSScriptRoot).Path.TrimEnd('\', '/')
$pidFile = Join-Path $root '.ojq.pid'
$port = 28500
if ($env:PORT) { $p = 0; if ([int]::TryParse($env:PORT, [ref]$p)) { $port = $p } }

Write-Host '正在停止全部 OJqACM 服务（所有实例，含所有端口）...'

# 1) PID 文件：兼容旧脚本，以及手工执行 node server.js 启动的实例
$known = @()
if (Test-Path -LiteralPath $pidFile) {
  foreach ($line in Get-Content -LiteralPath $pidFile) {
    $m = [regex]::Match([string]$line, '\d+')
    if ($m.Success) { $known += [int]$m.Value }
  }
}

# 2) 默认端口（或 PORT 指定端口）上的监听进程
$portOwners = @()
if (Get-Command Get-NetTCPConnection -ErrorAction SilentlyContinue) {
  $portOwners = @(Get-NetTCPConnection -State Listen |
    Where-Object { $_.LocalPort -eq $port } |
    ForEach-Object { [int]$_.OwningProcess } | Sort-Object -Unique)
} else {
  $portOwners = @(& netstat -ano -p tcp |
    Where-Object { $_ -match ":$port\s" -and $_ -match 'LISTENING' } |
    ForEach-Object { ($_ -split '\s+')[-1] } |
    Where-Object { $_ -match '^\d+$' } |
    ForEach-Object { [int]$_ } | Sort-Object -Unique)
}
$portOwners = @($portOwners | Where-Object { $_ -gt 0 })

# 3) 所有 node server.js 进程；只结束能确认属于本项目目录的实例
$procs = @(Get-CimInstance Win32_Process |
  Where-Object { $_.Name -match '^node(\.exe)?$' -and $_.CommandLine -match 'server\.js' })

$targets = @()
foreach ($proc in $procs) {
  $id = [int]$proc.ProcessId
  $reason = $null
  $cmdKey = $proc.CommandLine.Replace('/', '\')
  $rootKey = $root.Replace('/', '\')
  if ($cmdKey.IndexOf($rootKey, [StringComparison]::OrdinalIgnoreCase) -ge 0) {
    $reason = '本项目启动'
  } elseif ($known -contains $id) {
    $reason = 'PID 文件'
  } elseif ($portOwners -contains $id) {
    $reason = "监听端口 $port"
  }
  if ($reason) { $targets += [pscustomobject]@{ Id = $id; Reason = $reason } }
}
$targets = @($targets | Sort-Object Id -Unique)

if ($targets.Count -eq 0) {
  Remove-Item -LiteralPath $pidFile -Force -ErrorAction SilentlyContinue
  Write-Host '未发现运行中的 OJqACM 服务：所有服务均已停止。'
  exit 0
}

$failed = @()
foreach ($t in $targets) {
  Write-Host ('  正在停止 PID={0}（{1}）' -f $t.Id, $t.Reason)
  & taskkill /PID $t.Id /T /F | Out-Null
  if ($LASTEXITCODE -ne 0) { $failed += $t.Id }
}

# 进程被强制结束后不会自行清理 PID 文件，这里统一删除
Remove-Item -LiteralPath $pidFile -Force -ErrorAction SilentlyContinue

if ($failed.Count -gt 0) {
  Write-Host ('部分进程无法结束（PID: {0}），请以管理员身份重试。' -f ($failed -join ', '))
  exit 5
}
Write-Host ('已停止 {0} 个 OJqACM 服务：所有实例、全部端口均已结束。' -f $targets.Count)
exit 0
