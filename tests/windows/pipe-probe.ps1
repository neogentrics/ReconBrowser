# Looks at a named pipe from outside. Used by pipe-access.mjs. Windows PowerShell 5.1.
#   -Mode rules     prints who the pipe lets in
#   -Mode open      tries to open it as you: for reading and writing, reading only, writing only
#   -Mode accounts  tries it as a second local account, made for this and removed again
#                   (needs an administrator), signed in three ways:
#                     LOCAL    an ordinary sign-in on this computer
#                     NETLOGON a network sign-in, the kind another computer gets
#                     SHARE    through Windows file sharing, with that account's password
#                   With -AllowAccount, it then puts that account on the pipe's access
#                   list and tries again, so that only the rule against network
#                   sign-ins is left to keep it out. Use that on a test pipe only.
param(
  [Parameter(Mandatory = $true)][ValidateSet('rules', 'open', 'accounts')][string]$Mode,
  [Parameter(Mandatory = $true)][string]$Name,
  [string]$Server = '.',
  [switch]$AllowAccount
)
$ErrorActionPreference = 'Stop'

function Describe-Failure($record) {
  $inner = $record.Exception
  while ($inner.InnerException) { $inner = $inner.InnerException }
  if ($inner -is [System.UnauthorizedAccessException]) { return 'denied' }
  if ($inner -is [System.TimeoutException]) { return 'no-answer' }
  return 'failed: ' + ($inner.Message -replace '\s+', ' ').Trim()
}

function Try-Open([string]$at, [string]$direction) {
  $pipe = $null
  try {
    $pipe = New-Object System.IO.Pipes.NamedPipeClientStream($at, $Name, [System.IO.Pipes.PipeDirection]$direction)
    $pipe.Connect(4000)
    return 'opened'
  } catch {
    return Describe-Failure $_
  } finally {
    if ($pipe) { $pipe.Dispose() }
  }
}

function Report-Opens([string]$label, [string]$at) {
  foreach ($direction in 'InOut', 'In', 'Out') {
    Write-Output ($label + ' ' + $direction + ' ' + (Try-Open $at $direction))
  }
}

function Open-ForRules([System.IO.Pipes.PipeAccessRights]$rights) {
  $pipe = New-Object System.IO.Pipes.NamedPipeClientStream('.', $Name, $rights, [System.IO.Pipes.PipeOptions]::None, [System.Security.Principal.TokenImpersonationLevel]::Anonymous, [System.IO.HandleInheritability]::None)
  $pipe.Connect(4000)
  return $pipe
}

if ($Mode -eq 'rules') {
  $pipe = Open-ForRules ([System.IO.Pipes.PipeAccessRights]'ReadData, ReadPermissions')
  Write-Output ('USER ' + [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value)
  $pipe.GetAccessControl().GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier]) |
    ForEach-Object { Write-Output ('RULE ' + $_.AccessControlType + ' ' + $_.IdentityReference.Value + ' ' + $_.PipeAccessRights) }
  $pipe.Dispose()
  Write-Output 'DONE'
  exit 0
}

if ($Mode -eq 'open') {
  Report-Opens 'OPEN' $Server
  Write-Output 'DONE'
  exit 0
}

$admin = ([System.Security.Principal.WindowsPrincipal][System.Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([System.Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) {
  Write-Output 'SKIPPED needs an administrator'
  exit 0
}

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class RbLogon {
  [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  public static extern bool LogonUser(string user, string domain, string password, int type, int provider, out IntPtr token);
}
'@

$account = 'rbpipetest' + (Get-Random -Minimum 1000 -Maximum 9999)
$bytes = New-Object byte[] 18
[System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$password = 'Aa1!' + [Convert]::ToBase64String($bytes)   # never printed
# A second loopback address, so this sign-in can't clash with one you already have
$share = '\\127.0.0.2\IPC$'

# Opens the pipe while acting as the account, signed in the given way (2 ordinary, 3 network)
function Report-As([string]$label, [int]$logonType) {
  $token = [IntPtr]::Zero
  if (-not [RbLogon]::LogonUser($account, '.', $password, $logonType, 0, [ref]$token)) {
    Write-Output ('NOTE ' + $label + ' could not sign in, error ' + [Runtime.InteropServices.Marshal]::GetLastWin32Error())
    return
  }
  $acting = [System.Security.Principal.WindowsIdentity]::Impersonate($token)
  try {
    $groups = [System.Security.Principal.WindowsIdentity]::GetCurrent().Groups | ForEach-Object { $_.Value }
    $results = @(Report-Opens $label '.')
  } finally {
    $acting.Undo()
  }
  # S-1-5-2 is the mark of a network sign-in, which the pipe's rule looks for
  Write-Output ('NOTE ' + $label + ' sign-in is marked as network: ' + ($groups -contains 'S-1-5-2'))
  $results
}

function Report-ThroughSharing([string]$label) {
  $ErrorActionPreference = 'Continue'
  $said = & net.exe use $share $password "/user:$env:COMPUTERNAME\$account" 2>&1
  if ($LASTEXITCODE -ne 0) {
    Write-Output ('NOTE ' + $label + ' could not sign in to file sharing: ' + (($said | Out-String) -replace '\s+', ' ').Trim())
    return
  }
  try {
    Report-Opens $label '127.0.0.2'
  } finally {
    & net.exe use $share /delete /y 2>&1 | Out-Null
  }
}

function Report-AllWays([string]$prefix) {
  Report-As ($prefix + 'LOCAL') 2
  Report-As ($prefix + 'NETLOGON') 3
  Report-ThroughSharing ($prefix + 'SHARE')
}

New-LocalUser -Name $account -Password (ConvertTo-SecureString $password -AsPlainText -Force) -AccountNeverExpires | Out-Null
try {
  Add-LocalGroupMember -SID 'S-1-5-32-545' -Member $account   # the Users group
  Report-AllWays ''
  if ($AllowAccount) {
    $sid = (Get-LocalUser -Name $account).SID
    $pipe = Open-ForRules ([System.IO.Pipes.PipeAccessRights]'ReadWrite, ChangePermissions')
    $security = $pipe.GetAccessControl()
    $security.AddAccessRule((New-Object System.IO.Pipes.PipeAccessRule($sid, 'FullControl', 'Allow')))
    $pipe.SetAccessControl($security)
    $pipe.Dispose()
    Write-Output ('NOTE the account is now on the access list: ' + $sid.Value)
    Report-AllWays 'ALLOWED-'
  }
  Write-Output 'DONE'
} finally {
  Remove-LocalUser -Name $account
}
