# Shared by Start-NoctQ.ps1, Restart-NoctQ.ps1 and Start-Test.ps1.

# Keep the last three logs as NAME.1 (newest) to NAME.3, so a restart does not erase the reason for it.
function Backup-Log([string]$Path){
  if(-not (Test-Path -LiteralPath $Path) -or (Get-Item -LiteralPath $Path).Length -eq 0){return}
  try{
    for($i=2;$i -ge 1;$i--){
      if(Test-Path -LiteralPath "$Path.$i"){Move-Item -LiteralPath "$Path.$i" -Destination "$Path.$($i+1)" -Force -ErrorAction Stop}
    }
    Move-Item -LiteralPath $Path -Destination "$Path.1" -Force -ErrorAction Stop
  }catch{Write-Warning "Could not keep the old log ${Path}: $($_.Exception.Message)"}
}

# An icon that starts NoctQ. Returns its path. An older one is replaced.
function New-Shortcut([string]$Folder){
  # WScript.Shell cannot write a path with letters that the system code page does not have. The shell itself can, but only into a file that is there.
  $file=Join-Path $Folder 'NoctQ.lnk'
  [IO.File]::WriteAllBytes($file,[byte[]]@())
  $link=(New-Object -ComObject Shell.Application).NameSpace($Folder).ParseName('NoctQ.lnk').GetLink
  $link.Path=Join-Path $PSScriptRoot 'Start-NoctQ.cmd'
  $link.WorkingDirectory=$PSScriptRoot
  $link.Save()
  return $file
}

# After a second double click both would find the ports free. The later one waits, and then finds everything running.
# Whoever gets the turn has to give it back with ReleaseMutex.
function Enter-Turn([int]$Port){
  $turn=New-Object Threading.Mutex $false,"Local\NoctQ-start-$Port"
  try{
    if(-not $turn.WaitOne(0)){Write-Host 'NoctQ is starting already. Waiting for it.';[void]$turn.WaitOne()}
  }catch [Threading.AbandonedMutexException]{} # The other window was closed halfway. It is our turn now.
  return $turn
}

# Who listens on a port, as an object with its OwningProcess, or nothing. Get-NetTCPConnection says the same, but with 1300 connections on the computer it took 2 seconds each time, and a restart asks more than ten times.
# The word for the state is another one in each language of Windows. The address of the other side is not: only somebody who listens has none.
function Get-Listener([int]$Port){
  foreach($line in (netstat.exe -ano)){
    $part=$line.Trim() -split '\s+'
    if($part.Count -ge 5 -and $part[1].EndsWith(":$Port") -and $part[2] -in '0.0.0.0:0','[::]:0'){return [pscustomobject]@{OwningProcess=[int]$part[-1]}}
  }
}

# A service that is closing holds its port for a moment. Returns whether the port became free.
function Wait-PortFree([int]$Port,[int]$Seconds=20){
  $until=(Get-Date).AddSeconds($Seconds)
  while(Get-Listener $Port){
    if((Get-Date) -ge $until){return $false}
    Start-Sleep -Milliseconds 250
  }
  return $true
}
