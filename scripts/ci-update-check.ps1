# CI: update from the last release, for an install for one person and for everyone, the way Restart to update does it.
# The new version must land in the same folder, replace the old program, keep the person's settings, start, and leave
# one entry in Add/Remove Programs. Never run this on a computer you use: it installs and removes the app.
# (Same idea as RT Markdown Reader's scripts/ci-update-check.ps1, for this app's names.)
param(
  [Parameter(Mandatory)] [string] $OldSetup,
  [Parameter(Mandatory)] [string] $NewSetup
)
$ErrorActionPreference = 'Stop'
$keys = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*'
$name = 'Recon Browser'
# The version the new setup is for, from its file name (ReconBrowser-1.12.0-Setup.exe)
$newVersion = [regex]::Match((Split-Path $NewSetup -Leaf), '-(\d[^-]*)-Setup').Groups[1].Value
if (-not $newVersion) { throw "Can't read a version from $NewSetup" }

function Get-Entries { Get-ItemProperty $keys -ErrorAction SilentlyContinue | Where-Object DisplayName -like "$name*" }

function Get-OneEntry {
  $entries = @(Get-Entries)
  if ($entries.Count -ne 1) { throw "Expected one entry in Add/Remove Programs, found: $($entries.DisplayName -join ', ')" }
  $entries[0]
}

function Get-InstallFolder($entry) {
  if ($entry.UninstallString -notmatch '^"([^"]+)"') { throw "Can't read: $($entry.UninstallString)" }
  Split-Path $Matches[1]
}

function Get-Links {
  $folders = "$env:APPDATA\Microsoft\Windows\Start Menu\Programs", "$env:ProgramData\Microsoft\Windows\Start Menu\Programs"
  @(Get-ChildItem $folders -Recurse -Filter "$name*.lnk" -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Name)
}

foreach ($mode in 'one person', 'everyone') {
  Write-Host "--- install for $mode"
  $flags = if ($mode -eq 'everyone') { '/S', '/allusers' } else { , '/S' }
  Start-Process -Wait -FilePath $OldSetup -ArgumentList $flags

  $entry = Get-OneEntry
  $dir = Get-InstallFolder $entry
  $oldVersion = $entry.DisplayVersion
  Write-Host "Installed: $($entry.DisplayName) $oldVersion in $dir"
  if (-not (Test-Path (Join-Path $dir "$name.exe"))) { throw 'The old version did not install.' }

  # Something the person would have kept: a file in the settings folder.
  $data = Join-Path $env:APPDATA $name
  New-Item -ItemType Directory -Force $data | Out-Null
  Set-Content (Join-Path $data 'update-check.txt') 'kept'

  # The same arguments the app gives the installer on Restart to update, apart from reopening it.
  Start-Process -Wait -FilePath $NewSetup -ArgumentList '--updated', '/S'

  $entry = Get-OneEntry
  Write-Host "Updated: $($entry.DisplayName) $($entry.DisplayVersion), publisher $($entry.Publisher)"
  if ($entry.DisplayVersion -ne $newVersion) { throw "Add/Remove Programs shows version $($entry.DisplayVersion), not $newVersion." }
  if ((Get-InstallFolder $entry) -ne $dir) { throw "It moved to $(Get-InstallFolder $entry)" }
  $exe = Join-Path $dir "$name.exe"
  if (-not (Test-Path $exe)) { throw 'The new program is not in the same folder.' }
  $links = Get-Links
  Write-Host "Start menu: $($links -join ', ')"
  if ($links -notcontains "$name.lnk") { throw 'The Start menu shortcut is missing.' }

  $app = Start-Process -PassThru -FilePath $exe
  Start-Sleep -Seconds 12
  if ($app.HasExited) { throw "The updated app quit by itself (exit code $($app.ExitCode))." }
  Get-Process -Name $name -ErrorAction SilentlyContinue | Stop-Process -Force
  Start-Sleep -Seconds 2
  if ((Get-Content (Join-Path $data 'update-check.txt') -Raw) -notmatch 'kept') { throw 'Settings were lost.' }

  $args = @('/S', "_?=$dir")
  if ($entry.UninstallString -match '/allusers') { $args = @('/allusers') + $args }
  if ($entry.UninstallString -notmatch '^"([^"]+)"') { throw 'No uninstaller.' }
  Start-Process -Wait -FilePath $Matches[1] -ArgumentList $args
  if (@(Get-Entries).Count) { throw 'It did not uninstall.' }
  Remove-Item $data -Recurse -Force -ErrorAction SilentlyContinue
  Remove-Item $dir -Recurse -Force -ErrorAction SilentlyContinue
}
Write-Host 'Updating from the last release works.'
