# Installs the latest GateKeeper on Windows.
#   irm https://raw.githubusercontent.com/amanverma21/GateKeeper/master/install.ps1 | iex
# Pin a version:  $env:GATEKEEPER_VERSION = 'v0.1.0'; irm <url> | iex
$ErrorActionPreference = 'Stop'
$repo = 'amanverma21/GateKeeper'

$api = if ($env:GATEKEEPER_VERSION) { "https://api.github.com/repos/$repo/releases/tags/$($env:GATEKEEPER_VERSION)" } else { "https://api.github.com/repos/$repo/releases/latest" }

Write-Host 'Finding the latest GateKeeper for Windows...'
$release = Invoke-RestMethod -Uri $api -Headers @{ 'User-Agent' = 'gatekeeper-installer' }
$asset = $release.assets | Where-Object { $_.name -like '*win-x64-setup.exe' } | Select-Object -First 1
if (-not $asset) { throw "Could not find a Windows download. Check https://github.com/$repo/releases" }

$file = Join-Path $env:TEMP $asset.name
Write-Host "Downloading $($asset.name)..."
Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $file -UseBasicParsing
# The app is not signed. Unblocking skips the SmartScreen warning.
Unblock-File $file

Write-Host 'Installing...'
Start-Process -FilePath $file -ArgumentList '/S' -Wait
Remove-Item $file -Force

$exe = Join-Path $env:LOCALAPPDATA 'Programs\GateKeeper\GateKeeper.exe'
Write-Host 'Done. Opening GateKeeper.'
if (Test-Path $exe) { Start-Process $exe }
