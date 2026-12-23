# Start ComfyUI (offline) and the workbench. Safe to run again: running services are kept.
# -Shortcut starts nothing. It puts an icon on the desktop that does the same as a double click on Start-NoctQ.cmd.
param([switch]$NoBrowser,[switch]$Shortcut)
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'Service-Tools.ps1')
$settings=Join-Path $PSScriptRoot 'noctq.local.json'
if(-not (Test-Path -LiteralPath $settings)){throw 'First run: use Setup-NoctQ.ps1 -Write to create noctq.local.json.'}
$chosen=(Get-Content -LiteralPath $settings -Raw -Encoding UTF8 | ConvertFrom-Json).python
$python=@($chosen,(Join-Path $PSScriptRoot 'python_embeded\python.exe')) |
  Where-Object {$_ -and (Test-Path -LiteralPath $_)} | Select-Object -First 1
if(-not $python){$python=(Get-Command python -ErrorAction Stop).Source}
$raw=& $python -s -B (Join-Path $PSScriptRoot 'app\noctq_config.py')
if($LASTEXITCODE -ne 0){throw 'noctq.local.json is invalid. The reason is printed above.'}
$config=$raw | ConvertFrom-Json
if($config.sandbox){throw 'This folder is a sandbox. Use Start-Test.ps1 instead.'}
if($Shortcut){Write-Output "Shortcut: $(New-Shortcut ([Environment]::GetFolderPath('Desktop')))";return}
$logs=Join-Path $PSScriptRoot 'logs'
New-Item -ItemType Directory -Force -Path $logs | Out-Null
$board=Join-Path $PSScriptRoot 'app\noctq_board.py'

function Get-Listener([int]$Port){
  $c=Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if($c){Get-CimInstance Win32_Process -Filter "ProcessId=$($c.OwningProcess)"}
}
function Start-Service2([string]$Name,[int]$Port,[string]$Script,[string[]]$Extra,[string]$Folder){
  $running=Get-Listener $Port
  if($running){
    if($running.CommandLine -notlike "*$Script*"){throw "Port $Port belongs to another program (PID $($running.ProcessId)). Nothing was started."}
    if($Name -eq 'comfy' -and $running.CommandLine -notlike '*--offline*'){Write-Warning 'ComfyUI is already running without --offline. Restart it when it is idle.'}
    Write-Output "Already running: $Name on $Port"
    return
  }
  if(-not (Wait-PortFree $Port)){throw "Port $Port is still in use. Nothing was started."}
  foreach($kind in 'out','err'){Backup-Log (Join-Path $logs "$Name.$kind.log")}
  # The supervisor starts ComfyUI again after a native crash.
  $keeper=if($Name -eq 'comfy'){@('-s','-B','-u',"`"$(Join-Path $PSScriptRoot 'app\noctq_supervise.py')`"","`"$python`"")}else{@()}
  $line=($keeper + @('-s','-B','-u',"`"$Script`"") + ($Extra | ForEach-Object {"`"$_`""})) -join ' '
  $p=Start-Process -FilePath $python -ArgumentList $line -WorkingDirectory $Folder -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput (Join-Path $logs "$Name.out.log") -RedirectStandardError (Join-Path $logs "$Name.err.log")
  for($i=0;$i -lt 240;$i++){
    if(Get-Listener $Port){Write-Output "Started: $Name on $Port (PID $($p.Id))";return}
    if($p.HasExited){throw "$Name stopped during startup. Read logs\$Name.err.log"}
    Start-Sleep -Milliseconds 500
  }
  throw "$Name did not open port $Port within 2 minutes. Read logs\$Name.err.log"
}
if(-not (Test-Path -LiteralPath $config.comfy_main)){throw "ComfyUI was not found: $($config.comfy_main)"}
# After a second double click both would find the ports free. The later one waits, and then finds everything running.
$turn=New-Object Threading.Mutex $false,"Local\NoctQ-start-$($config.board_port)"
try{
  if(-not $turn.WaitOne(0)){Write-Output 'NoctQ is starting already. Waiting for it.';[void]$turn.WaitOne()}
}catch [Threading.AbandonedMutexException]{} # The other window was closed halfway. It is our turn now.
try{
  Start-Service2 'comfy' $config.comfy_port $config.comfy_main $config.comfy_args (Split-Path $config.comfy_main)
  Start-Service2 'board' $config.board_port $board @() $PSScriptRoot
}finally{$turn.ReleaseMutex();$turn.Dispose()}
if(-not $NoBrowser){Start-Process "http://127.0.0.1:$($config.board_port)/"}
