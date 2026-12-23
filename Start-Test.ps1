# Start the sandboxed test environment. Ports come from noctq.local.json.
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'Service-Tools.ps1')
$python=Join-Path $PSScriptRoot 'python_embeded\python.exe'
if(-not (Test-Path -LiteralPath $python)){throw 'python_embeded is missing. See docs/DEVELOPMENT.md'}
$raw=& $python -s -B (Join-Path $PSScriptRoot 'app\noctq_config.py')
if($LASTEXITCODE -ne 0){throw 'noctq.local.json is invalid. The reason is printed above.'}
$config=$raw | ConvertFrom-Json
if(-not $config.sandbox){throw 'This folder is not marked as a sandbox. Use Start-NoctQ.ps1 instead.'}
New-Item -ItemType Directory -Force -Path (Join-Path $PSScriptRoot 'logs') | Out-Null
# Windows PowerShell 5.1 adds a space at the end of the command line, so the patterns end with a star.
function Get-Ours([string]$Name){
  Get-CimInstance Win32_Process -Filter "Name='python.exe'" | Where-Object {$_.ExecutablePath -eq $python -and $_.CommandLine -like "*test_boot.py $Name*"}
}
foreach ($item in @(@('comfy',$config.comfy_port),@('board',$config.board_port))) {
  $name=$item[0]
  $port=$item[1]
  $listener=Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if($listener){
    $proc=Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)"
    if(-not $proc){
      # Its process is gone, and Windows still closes the port.
      if(-not (Wait-PortFree $port)){throw "Port $port is still in use"}
    }
    elseif($proc.ExecutablePath -ne $python -or $proc.CommandLine -notlike "*test_boot.py $name*"){throw "Occupied port $port"}
    else{
      Write-Output "Already running $name $port"
      continue
    }
  }
  # A process without a port is either starting or closing. Give it time to show which.
  for($i=0;$i -lt 40 -and (Get-Ours $name) -and -not (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue);$i++){Start-Sleep -Milliseconds 500}
  $starting=@(Get-Ours $name)
  if($starting -and (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)){Write-Output "Already running $name $port";continue}
  if($starting){Write-Output "Startup pending $name PID $($starting.ProcessId -join ', ')";continue}
  # The supervisor starts ComfyUI again after a native crash.
  $keeper=if($name -eq 'comfy'){"-s -B -u app/noctq_supervise.py `"$python`" "}else{''}
  foreach($kind in 'out','err'){Backup-Log "$PSScriptRoot\logs\$name.$kind.log"}
  $p=Start-Process -FilePath $python -ArgumentList "$keeper-s -B -u app/test_boot.py $name" -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -RedirectStandardOutput "$PSScriptRoot\logs\$name.out.log" -RedirectStandardError "$PSScriptRoot\logs\$name.err.log" -PassThru
  Write-Output "$name $port PID $($p.Id)"
}
