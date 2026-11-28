[CmdletBinding(SupportsShouldProcess = $true)]
param(
  [string]$DeployHost = 'hcholm@hch.no',
  [string]$TargetDir = '/eget/hch.no/www/imgrid'
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if ($TargetDir -ne '/eget/hch.no/www/imgrid') {
  throw 'This deployment is restricted to /eget/hch.no/www/imgrid.'
}
foreach ($taskCommand in @('tar','scp','ssh')) {
  if (-not (Get-Command $taskCommand -ErrorAction SilentlyContinue)) { throw "Missing command: $taskCommand" }
}
$taskRoot = Split-Path -Parent $PSScriptRoot
$taskStaging = Join-Path $taskRoot '.local'
New-Item -ItemType Directory -Force -Path $taskStaging -WhatIf:$false | Out-Null
$taskArchive = Join-Path $taskStaging 'imgrid.tar.gz'
$taskRemoteArchive = '/tmp/imgrid-' + [guid]::NewGuid().ToString('N') + '.tar.gz'
$taskFiles = @('index.html','styles.css','app.js','core.js','render.js','LICENSE','assets')
foreach ($taskFile in $taskFiles) {
  if (-not (Test-Path -LiteralPath (Join-Path $taskRoot $taskFile))) { throw "Missing app file: $taskFile" }
}
Push-Location $taskRoot
try {
  & tar '-czf' $taskArchive @taskFiles
  if ($LASTEXITCODE -ne 0) { throw 'Could not package Imgrid.' }
  if ($PSCmdlet.ShouldProcess("${DeployHost}:${TargetDir}", 'Upload and extract only Imgrid app files')) {
    & scp '-B' $taskArchive "${DeployHost}:$taskRemoteArchive"
    if ($LASTEXITCODE -ne 0) { throw 'Upload failed.' }
    # Both remote paths are fixed above; no recursive removal or homepage files.
    $taskRemoteCommand = "set -e; mkdir -p '$TargetDir'; tar -xzf '$taskRemoteArchive' -C '$TargetDir'; rm -f '$taskRemoteArchive'"
    & ssh '-o' 'BatchMode=yes' $DeployHost $taskRemoteCommand
    if ($LASTEXITCODE -ne 0) { throw 'Remote extraction failed.' }
    Write-Host 'Imgrid deployed: https://hch.no/imgrid/'
  }
}
finally { Pop-Location }
