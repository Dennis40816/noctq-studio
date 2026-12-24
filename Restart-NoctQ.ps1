# Restart the workbench and its ComfyUI. noctq.local.json decides whether this folder is a sandbox or a normal install.
# Only processes of this folder are stopped, and the Ollama and the Basalt that it started. A style that learns goes on meanwhile. -Force restarts even while a job is running. -Stop leaves all of them stopped, which frees their memory.
param([switch]$Force,[switch]$Stop)
$ErrorActionPreference='Stop'
$settings=Join-Path $PSScriptRoot 'noctq.local.json'
if(-not (Test-Path -LiteralPath $settings)){throw 'First run: use Setup-NoctQ.ps1 -Write to create noctq.local.json.'}
$private=Join-Path $PSScriptRoot 'python_embeded\python.exe'
$python=@((Get-Content -LiteralPath $settings -Raw -Encoding UTF8 | ConvertFrom-Json).python,$private) |
  Where-Object {$_ -and (Test-Path -LiteralPath $_)} | Select-Object -First 1
if(-not $python){$python=(Get-Command python -ErrorAction Stop).Source}
$raw=& $python -s -B (Join-Path $PSScriptRoot 'app\noctq_config.py')
if($LASTEXITCODE -ne 0){throw 'noctq.local.json is invalid. The reason is printed above.'}
$config=$raw | ConvertFrom-Json
$board="http://127.0.0.1:$($config.board_port)"
$ports=[ordered]@{comfy=$config.comfy_port;board=$config.board_port}

function Test-Ours($Process){
  $line=[string]$Process.CommandLine
  if($config.sandbox){return $Process.ExecutablePath -eq $private -and $line -match 'test_boot\.py (comfy|board)'}
  # Up to version 1 the program was directly in this folder. An update still has to stop the services that began there.
  foreach($script in (Join-Path $PSScriptRoot 'app\noctq_board.py'),(Join-Path $PSScriptRoot 'noctq_board.py'),$config.comfy_main){
    if($line.IndexOf($script,[StringComparison]::OrdinalIgnoreCase) -ge 0){return $true}
  }
  return $false
}
# What a restart would cut off. A style that learns needs neither ComfyUI nor a large model: it goes on, and the new workbench finds it.
# An older workbench says no more than that it is busy, so its training is asked for. -All: a training counts as well.
function Test-Busy([string]$Board,[switch]$All){
  $health=try{Invoke-RestMethod "$Board/health" -TimeoutSec 5}catch{$null}
  if(-not $health.busy){return $false}
  if($All -or $health.working -or $health.active -or $health.analyzing){return $true}
  if($null -ne $health.working){return $health.training -ne 'train'}
  $name=try{(Invoke-RestMethod "$Board/api/training" -TimeoutSec 5).running}catch{$null}
  $run=if($name){try{(Invoke-RestMethod "$Board/api/training/$([uri]::EscapeDataString($name))" -TimeoutSec 5).run}catch{$null}}
  return $run.phase -ne 'train'
}
function Get-Listener([int]$Port){
  Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
}

# Check everything before the first stop, so that a refusal leaves both services as they were.
$ours=@(Get-CimInstance Win32_Process -Filter "Name='python.exe'" | Where-Object {Test-Ours $_})
foreach($name in $ports.Keys){
  $listener=Get-Listener $ports[$name]
  if($listener -and $listener.OwningProcess -notin $ours.ProcessId){
    throw "Port $($ports[$name]) belongs to another program (PID $($listener.OwningProcess)). Nothing was stopped."
  }
}
if($ours -and -not $Force){
  $queue=try{Invoke-RestMethod "http://127.0.0.1:$($config.comfy_port)/queue" -TimeoutSec 5}catch{$null}
  if((Test-Busy $board -All:$Stop) -or $queue.queue_running -or $queue.queue_pending){
    throw 'A job is running. Nothing was stopped. Wait for it, or use -Force.'
  }
}
# A language model that only stays for the next question goes first. An Ollama that is not stopped below would keep it for some minutes.
if($ours -and (Get-Listener $config.board_port)){
  try{$null=Invoke-RestMethod "$board/api/gpu-release" -Method Post -Headers @{Origin=$board;'X-NoctQ-Board'='1'} -TimeoutSec 20}catch{}
}
# Supervisors first, so that none of them starts ComfyUI again.
$ours | Sort-Object {$_.CommandLine -notlike '*noctq_supervise.py*'} | ForEach-Object {
  Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
  Wait-Process -Id $_.ProcessId -Timeout 20 -ErrorAction SilentlyContinue
  Write-Output "Stopped PID $($_.ProcessId)"
}
# Its Ollama starts again with the next question, and then with the settings of today. The one of Ollama's own app, on port 11434, stays.
$ollama=if($config.ollama_autostart -and $config.ollama_port -ne 11434){Get-Listener $config.ollama_port}
if($ollama -and (Get-Process -Id $ollama.OwningProcess -ErrorAction SilentlyContinue).ProcessName -eq 'ollama'){
  taskkill /PID $ollama.OwningProcess /T /F | Out-Null
  Write-Output "Stopped Ollama, PID $($ollama.OwningProcess)"
}
& $python -s -B (Join-Path $PSScriptRoot 'app\noctq_basalt.py') # Also when the settings have no model for it any more.
if($Stop){Write-Output "Stopped. Run this script again without -Stop to start both.";return}

if($config.sandbox){& (Join-Path $PSScriptRoot 'Start-Test.ps1')}
else{& (Join-Path $PSScriptRoot 'Start-NoctQ.ps1') -NoBrowser}

foreach($name in $ports.Keys){
  $until=(Get-Date).AddMinutes(3)
  while(-not (Get-Listener $ports[$name])){
    if((Get-Date) -ge $until){throw "$name did not open port $($ports[$name]) within 3 minutes. Read logs\$name.err.log"}
    Start-Sleep -Milliseconds 500
  }
  Write-Output "Ready: $name on $($ports[$name])"
}
Write-Output "Open $board/ and press Ctrl+F5"
