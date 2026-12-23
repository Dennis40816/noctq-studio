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

# A service that is closing holds its port for a moment. Returns whether the port became free.
function Wait-PortFree([int]$Port,[int]$Seconds=20){
  $until=(Get-Date).AddSeconds($Seconds)
  while(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue){
    if((Get-Date) -ge $until){return $false}
    Start-Sleep -Milliseconds 250
  }
  return $true
}
