# Bring the program in this folder to another version from GitHub, then restart it.
# Only files of the program are replaced. Settings, history, pictures, styles, trainings and models are not in Git and stay as they are.
# -Version: a tag, a branch or a whole commit. -Back: the version before the last update. -Check: only tell what would change.
param([string]$Version='main',[switch]$Back,[switch]$Check,[string]$From='https://github.com/Dennis40816/noctq-studio.git')
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new() # Names of files and of versions may be Chinese.
if(-not (Get-Command git -ErrorAction SilentlyContinue)){throw 'This needs Git: https://git-scm.com/download/win'}
$before='refs/noctq/before'

function Invoke-Git{
  # Windows PowerShell takes every line that Git writes to its error output for an error.
  $ErrorActionPreference='Continue'
  $out=& git.exe -C $PSScriptRoot -c core.quotepath=false -c core.safecrlf=false -c advice.detachedHead=false @args 2>&1
  $script:code=$LASTEXITCODE
  $out | ForEach-Object {[string]$_}
}
function Get-Git{
  $out=Invoke-Git @args
  if($script:code){throw "git $($args[0]) failed: $($out -join ' ')"}
  $out
}
function Set-Files([string]$Commit){
  Get-Git update-ref --no-deref HEAD $Commit | Out-Null # A branch of a developer stays where it is.
  Get-Git reset --quiet --hard | Out-Null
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

# A folder that was unpacked or copied has no history yet.
if(-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot '.git'))){Get-Git init --quiet | Out-Null}
Get-Git fetch --quiet --tags $From '+refs/heads/main:refs/noctq/main' | Out-Null
if($Back){
  $target=Invoke-Git rev-parse --verify --quiet $before
  if($script:code){throw 'There is no version to go back to yet.'}
}elseif($Version -eq 'main'){$target=Get-Git rev-parse refs/noctq/main}
else{
  Invoke-Git fetch --quiet $From $Version | Out-Null
  $target=if($script:code){Get-Git rev-parse --verify "$Version^{commit}"}else{Get-Git rev-parse 'FETCH_HEAD^{commit}'}
}

# Which version is here? The files tell it, because they may have come without any history.
$index=Join-Path $PSScriptRoot '.git\noctq-index'
$env:GIT_INDEX_FILE=$index
try{
  Get-Git add --all | Out-Null
  $files=Get-Git write-tree
}finally{
  Remove-Item Env:\GIT_INDEX_FILE
  Remove-Item -LiteralPath $index -ErrorAction SilentlyContinue
}
$known=Get-Git log '--format=%H %T' refs/noctq/main $target | Where-Object {$_.EndsWith($files)} | Select-Object -First 1
$here=if($known){$known.Split(' ')[0]}else{$head=Invoke-Git rev-parse --verify --quiet HEAD;if(-not $script:code){$head}}
$own=@(if(-not $known){Get-Git diff --name-only --no-renames $(if($here){$here}else{$target}) $files})

if($here -eq $target -and -not $own){Write-Output "Already at $(Get-Git log -1 '--format=%h %s' $target)";return}
if($here){Write-Output "From $(Get-Git log -1 '--format=%h %cs %s' $here)"}
Write-Output "To   $(Get-Git log -1 '--format=%h %cs %s' $target)"
if($here){Get-Git log --reverse '--format=  %h %s' "$here..$target"}
if($own){Write-Output "Changed in this folder: $($own -join ', ')"}
if($Check){return}

# The restart asks this too. Asked before the first change, no program that works right now finds files of another version.
# Without settings this folder never ran, and what answers on the usual port belongs to another one.
$settings=Join-Path $PSScriptRoot 'noctq.local.json'
if(Test-Path -LiteralPath $settings){
  $port=(Get-Content -LiteralPath $settings -Raw -Encoding UTF8 | ConvertFrom-Json).board_port
  if(Test-Busy "http://127.0.0.1:$(if($port){$port}else{18189})"){throw 'A job is running. Nothing was changed. Wait for it, then run this again.'}
}

# Files that somebody changed here are kept beside the program. A new one that no version has stays where it is.
$kept=Join-Path $PSScriptRoot "cache\changed-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
foreach($name in $own){
  $file=Join-Path $PSScriptRoot $name
  if(-not (Test-Path -LiteralPath $file)){continue}
  $copy=Join-Path $kept $name
  New-Item -ItemType Directory -Force (Split-Path $copy) | Out-Null
  Copy-Item -LiteralPath $file $copy
}
if(Test-Path -LiteralPath $kept){Write-Output "Your changes are kept in $kept"}

$base=if($here){$here}else{$target}
Set-Files $base # So Git knows every file of the old version, and takes away those that the new one no longer has.
Set-Files $target
if($here){Get-Git update-ref $before $here | Out-Null} # Now, because a version that does not start is the best reason to go back.
try{& (Join-Path $PSScriptRoot 'Restart-NoctQ.ps1')}
catch{
  if("$_" -notmatch 'Nothing was stopped'){throw "$_ To go back: .\Update-NoctQ.ps1 -Back"}
  # A job is running. Its program and its page have to match, so the old files come back.
  Set-Files $base
  if(Test-Path -LiteralPath $kept){Copy-Item -Path (Join-Path $kept '*') $PSScriptRoot -Recurse -Force}
  throw "$_ The version was not changed."
}
Write-Output "Now at $(Get-Git log -1 '--format=%h %s' $target). To go back: .\Update-NoctQ.ps1 -Back"
