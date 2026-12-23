# Finds a Python interpreter and hands every argument to app\noctq_setup.py.
# Keep the UTF-8 BOM: Windows PowerShell 5.1 needs it to read the Chinese text.
$ErrorActionPreference = 'Stop'

function Test-Python([string]$Path, [string[]]$Prefix) {
  try {
    $text = & $Path @Prefix -c 'import sys;print(sys.version_info>=(3,10))' 2>$null
    return ($LASTEXITCODE -eq 0 -and "$text".Trim() -eq 'True')
  } catch { return $false }
}

$candidates = @()
if ($env:NOCTQ_PYTHON) { $candidates += , @($env:NOCTQ_PYTHON) }
$candidates += , @((Join-Path $PSScriptRoot 'python_embeded\python.exe'))
$candidates += , @((Join-Path $PSScriptRoot '.venv\Scripts\python.exe'))
$candidates += , @('py', '-3.13')
$candidates += , @('python')

$chosen = $null
foreach ($item in $candidates) {
  if (-not (Get-Command $item[0] -ErrorAction SilentlyContinue)) { continue }
  if (Test-Python $item[0] @($item | Select-Object -Skip 1)) { $chosen = $item; break }
}
if (-not $chosen) {
  Write-Host '找不到 Python 3.10 以上的版本。'
  Write-Host '請安裝 Python 3.13，或把環境變數 NOCTQ_PYTHON 設成 ComfyUI 的 python.exe 路徑，再執行一次。'
  exit 1
}

$prefix = @($chosen | Select-Object -Skip 1)
# Accept PowerShell style names too: -Write and --write are the same.
$names = @{ '-json' = '--json'; '-set' = '--set'; '-write' = '--write'; '-force' = '--force'
  '-verifyhash' = '--verify-hash'; '-download' = '--download'; '-help' = '--help' }
$options = @($args | ForEach-Object { if ($names.ContainsKey("$_".ToLower())) { $names["$_".ToLower()] } else { $_ } })
$console = [Console]::OutputEncoding
try {
  [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
  # Progress is written to stderr. In 5.1 that must not become a terminating error.
  $ErrorActionPreference = 'Continue'
  & $chosen[0] @prefix (Join-Path $PSScriptRoot 'app\noctq_setup.py') @options
  $code = $LASTEXITCODE
} finally {
  [Console]::OutputEncoding = $console
}
exit $code
