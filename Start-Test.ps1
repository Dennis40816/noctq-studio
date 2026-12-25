# Start the sandboxed test environment. Ports come from noctq.local.json. Safe to run again: running services are kept.
# -Preview starts what the test page for the phone needs instead: the test ComfyUI, and tools\preview.py, which keeps the workbench of that page running.
# Options of tools\preview.py may follow, for example: .\Start-Test.ps1 -Preview --port 18214
param([switch]$Preview,[Parameter(ValueFromRemainingArguments=$true)][string[]]$Options)
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'Service-Tools.ps1')
$python=Join-Path $PSScriptRoot 'python_embeded\python.exe'
if(-not (Test-Path -LiteralPath $python)){throw 'python_embeded is missing. See docs/DEVELOPMENT.md'}
$raw=& $python -s -B (Join-Path $PSScriptRoot 'app\noctq_config.py')
if($LASTEXITCODE -ne 0){throw 'noctq.local.json is invalid. The reason is printed above.'}
$config=$raw | ConvertFrom-Json
if(-not $config.sandbox){throw 'This folder is not marked as a sandbox. Use Start-NoctQ.ps1 instead.'}
New-Item -ItemType Directory -Force -Path (Join-Path $PSScriptRoot 'logs') | Out-Null

# Runs: what the command line of a service holds, so that it is found again. Serves: the same for the program that opens the port, when that is another one.
$services=@(@{Name='comfy';Port=$config.comfy_port;Runs=@('test_boot.py comfy')
  Line="-s -B -u app/noctq_supervise.py `"$python`" -s -B -u app/test_boot.py comfy"}) # The supervisor starts ComfyUI again after a native crash.
if($Preview){
  $tool=Join-Path $PSScriptRoot 'tools\preview.py'
  $raw=& $python -s -B $tool --show @Options
  if($LASTEXITCODE -ne 0){throw 'The preview was not started. The reason is printed above.'}
  $page=$raw | ConvertFrom-Json
  if($page.stopped){Write-Output "The preview stays off, because this file is there: $($page.stop) Delete it, then run this again.";return}
  $line="`"$tool`" --port $($page.port) "
  # The second one is the script that kept the preview running before tools\preview.py did.
  $services+=@{Name='preview';Port=$page.port;Runs=@($line,"$($page.data)\run.py");Serves=@($page.board)
    Line="-s -B -u $line--folder `"$($page.folder)`" --code `"$($page.code)`" --data `"$($page.data)`" --label `"$($page.label)`""}
}else{$services+=@{Name='board';Port=$config.board_port;Runs=@('test_boot.py board');Line='-s -B -u app/test_boot.py board'}}

function Test-Ours($Process,[string[]]$Marks){
  if($Process.ExecutablePath -ne $python){return $false}
  $line=([string]$Process.CommandLine).Replace('/','\')
  return [bool]($Marks | Where-Object {$line.IndexOf($_,[StringComparison]::OrdinalIgnoreCase) -ge 0})
}
function Get-Ours([string[]]$Marks){Get-CimInstance Win32_Process -Filter "Name='python.exe'" | Where-Object {Test-Ours $_ $Marks}}
function Get-Listener([int]$Port){Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1}

$turn=Enter-Turn $config.board_port
try{
  foreach($service in $services){
    $name=$service.Name
    $port=$service.Port
    $listener=Get-Listener $port
    if($listener){
      $proc=Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)"
      if(-not $proc){
        # Its process is gone, and Windows still closes the port.
        if(-not (Wait-PortFree $port)){throw "Port $port is still in use"}
      }
      elseif(-not (Test-Ours $proc $(if($service.Serves){$service.Serves}else{$service.Runs}))){throw "Occupied port $port"}
      else{
        Write-Output "Already running $name $port"
        continue
      }
    }
    # A process without a port is either starting or closing. Give it time to show which.
    for($i=0;$i -lt 40 -and (Get-Ours $service.Runs) -and -not (Get-Listener $port);$i++){Start-Sleep -Milliseconds 500}
    $starting=@(Get-Ours $service.Runs)
    if($starting -and (Get-Listener $port)){Write-Output "Already running $name $port";continue}
    if($starting){Write-Output "Startup pending $name PID $($starting.ProcessId -join ', ')";continue}
    foreach($kind in 'out','err'){Backup-Log "$PSScriptRoot\logs\$name.$kind.log"}
    $p=Start-Process -FilePath $python -ArgumentList $service.Line -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -RedirectStandardOutput "$PSScriptRoot\logs\$name.out.log" -RedirectStandardError "$PSScriptRoot\logs\$name.err.log" -PassThru
    Write-Output "$name $port PID $($p.Id)"
    if($name -ne 'preview'){continue}
    # It tries more than once. When it gives up, the reason belongs here too.
    for($i=0;$i -lt 240 -and -not $p.HasExited -and -not (Get-Listener $port);$i++){Start-Sleep -Milliseconds 500}
    if($p.HasExited){throw "The preview ended. $(Get-Content -LiteralPath "$PSScriptRoot\logs\$name.err.log" -Raw -Encoding UTF8)"}
    Write-Output $(if(Get-Listener $port){"Ready: $name on $port"}else{"Startup pending $name. Read $($page.data)\board.log"})
  }
}finally{$turn.ReleaseMutex();$turn.Dispose()}
