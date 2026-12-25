# Start ComfyUI (offline) and the workbench. Safe to run again: running services are kept.
# -Shortcut starts nothing. It puts an icon on the desktop that does the same as a double click on Start-NoctQ.cmd.
# -With and -Without start nothing either. They add a command to start_with in noctq.local.json, or take it out again. Those commands run at every start.
# A command is what you would type in PowerShell, for example: .\Start-NoctQ.ps1 -With 'D:\NoctQ-Test\Start-Test.ps1 -Preview'
param([switch]$NoBrowser,[switch]$Shortcut,[string]$With,[string]$Without)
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
# What keeps a command of start_with from working, as far as that shows without running it.
function Get-Fault([string]$Command){
  $errors=$null
  $tree=[Management.Automation.Language.Parser]::ParseInput($Command,[ref]$null,[ref]$errors)
  if($errors){return $errors[0].Message}
  $first=$tree.Find({param($part) $part -is [Management.Automation.Language.CommandAst]},$true)
  $name=if($first){$first.GetCommandName()}
  Push-Location -LiteralPath $PSScriptRoot
  try{if($name -and -not (Test-Path -LiteralPath $name) -and -not (Get-Command $name -ErrorAction SilentlyContinue)){return "$name was not found"}}
  finally{Pop-Location}
}
if($With -or $Without){
  if($With -and ($fault=Get-Fault $With)){Write-Warning "This will not start as it is: $fault"}
  $env:NOCTQ_COMMAND="$With$Without" # Windows PowerShell loses quotation marks between here and the program.
  try{& $python -s -B (Join-Path $PSScriptRoot 'app\noctq_setup.py') --start-with $(if($With){'add'}else{'remove'})}
  finally{Remove-Item Env:\NOCTQ_COMMAND}
  if($LASTEXITCODE -ne 0){throw 'The settings were not changed. The reason is printed above.'}
  return
}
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
$turn=Enter-Turn $config.board_port
try{
  Start-Service2 'comfy' $config.comfy_port $config.comfy_main $config.comfy_args (Split-Path $config.comfy_main)
  Start-Service2 'board' $config.board_port $board @() $PSScriptRoot
}finally{$turn.ReleaseMutex();$turn.Dispose()}
if(-not $NoBrowser){Start-Process "http://127.0.0.1:$($config.board_port)/"}
# Both services run by now. Whatever happens to the other commands is no reason to stop or to wait. What they print is in logs\start-with-1.log and so on.
if($config.start_with){
  try{
    Start-Process -FilePath $python -ArgumentList "-s -B `"$(Join-Path $PSScriptRoot 'app\noctq_start_with.py')`"" -WorkingDirectory $PSScriptRoot -WindowStyle Hidden
    foreach($command in $config.start_with){
      $fault=Get-Fault $command
      if($fault){Write-Warning "start_with: $command`: $fault"}else{Write-Output "Starting along: $command"}
    }
  }catch{Write-Warning "start_with: $($_.Exception.Message)"}
}
