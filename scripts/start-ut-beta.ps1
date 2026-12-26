param([switch]$Build,[switch]$Packaged,[switch]$NoBrowser)
$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot)
if($Packaged){
  $previewPort=4301
  $env:PREVIEW_PORT='4301'
  $env:DUEL_PORT='8801'
  $env:DUEL_ORIGIN='http://127.0.0.1:4301'
  $previewArgs='scripts/preview-ut-beta.mjs'
} else {
  $previewPort=4202
  $env:DUEL_PORT='8787'
  $previewArgs='node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4202 --strictPort'
  if($Build -or !(Test-Path "dist/index.html")){npm run build;if($LASTEXITCODE -ne 0){throw 'Build failed'}}
  node server/duel-relay/build.mjs
  if($LASTEXITCODE -ne 0){throw 'Relay build failed'}
}
# Use loopback only; never allow test-clock acceleration in actual play.
$env:DUEL_LOCAL_TEST='0'
$env:DUEL_TEST_CLOCK_RATE='1'
$node=(Get-Command node).Source
$relay=Start-Process $node -ArgumentList 'server/duel-relay/.local-build/server.mjs' -WorkingDirectory (Get-Location).Path -WindowStyle Hidden -PassThru
$preview=Start-Process $node -ArgumentList $previewArgs -WorkingDirectory (Get-Location).Path -WindowStyle Hidden -PassThru
try {
  Start-Sleep 2
  if($relay.HasExited -or $preview.HasExited){throw 'Local port in use or service could not start'}
  $health=Invoke-RestMethod "http://127.0.0.1:$env:DUEL_PORT/health" -TimeoutSec 5
  if($health.poolVersion -ne 'ut-beta-20261227-v2' -or $health.protocolVersion -ne 2 -or $health.clockRate -ne 1){throw 'Wrong relay version'}
  $url="http://127.0.0.1:$previewPort/?legends"
  if(!$NoBrowser){Start-Process $url}
  Write-Host "Local beta: $url"
  Write-Host 'Keep this window open. Ctrl+C to stop local servers.'
  while(!$relay.HasExited -and !$preview.HasExited){Start-Sleep 1}
} finally {Stop-Process -Id $relay.Id,$preview.Id -ErrorAction SilentlyContinue}
