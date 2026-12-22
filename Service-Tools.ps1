# Shared by Start-NoctQ.ps1 and Start-Test.ps1.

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

# A service that is closing holds its port for a moment. Returns whether the port became free.
function Wait-PortFree([int]$Port,[int]$Seconds=20){
  $until=(Get-Date).AddSeconds($Seconds)
  while(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue){
    if((Get-Date) -ge $until){return $false}
    Start-Sleep -Milliseconds 250
  }
  return $true
}
