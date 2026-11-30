# Looks at a named pipe from outside. Used by pipe-access.mjs. Windows PowerShell 5.1.
#   -Mode rules             prints who the pipe lets in
#   -Mode open              tries to open it for reading and writing, reading only, writing only
#   -Mode open-as-new-user  the same as a second local account, made for this and removed
#                           again (needs an administrator)
param(
  [Parameter(Mandatory = $true)][ValidateSet('rules', 'open', 'open-as-new-user')][string]$Mode,
  [Parameter(Mandatory = $true)][string]$Name,
  [string]$Server = '.'
)
$ErrorActionPreference = 'Stop'

function Describe-Failure($record) {
  $inner = $record.Exception
  while ($inner.InnerException) { $inner = $inner.InnerException }
  if ($inner -is [System.UnauthorizedAccessException]) { return 'denied' }
  if ($inner -is [System.TimeoutException]) { return 'no-answer' }
  return 'failed: ' + ($inner.Message -replace '\s+', ' ').Trim()
}

function Try-Open([string]$direction) {
  $pipe = $null
  try {
    $pipe = New-Object System.IO.Pipes.NamedPipeClientStream($Server, $Name, [System.IO.Pipes.PipeDirection]$direction)
    $pipe.Connect(4000)
    return 'opened'
  } catch {
    return Describe-Failure $_
  } finally {
    if ($pipe) { $pipe.Dispose() }
  }
}

function Report-Opens {
  foreach ($direction in 'InOut', 'In', 'Out') {
    Write-Output ('OPEN ' + $direction + ' ' + (Try-Open $direction))
  }
}

if ($Mode -eq 'rules') {
  $rights = [System.IO.Pipes.PipeAccessRights]'ReadData, ReadPermissions'
  $pipe = New-Object System.IO.Pipes.NamedPipeClientStream($Server, $Name, $rights, [System.IO.Pipes.PipeOptions]::None, [System.Security.Principal.TokenImpersonationLevel]::Anonymous, [System.IO.HandleInheritability]::None)
  $pipe.Connect(4000)
  Write-Output ('USER ' + [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value)
  $pipe.GetAccessControl().GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier]) |
    ForEach-Object { Write-Output ('RULE ' + $_.AccessControlType + ' ' + $_.IdentityReference.Value + ' ' + $_.PipeAccessRights) }
  $pipe.Dispose()
  Write-Output 'DONE'
  exit 0
}

if ($Mode -eq 'open') {
  Report-Opens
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
New-LocalUser -Name $account -Password (ConvertTo-SecureString $password -AsPlainText -Force) -AccountNeverExpires | Out-Null
try {
  Add-LocalGroupMember -SID 'S-1-5-32-545' -Member $account   # the Users group
  $token = [IntPtr]::Zero
  if (-not [RbLogon]::LogonUser($account, '.', $password, 2, 0, [ref]$token)) {
    throw ('could not sign in as the test account, error ' + [Runtime.InteropServices.Marshal]::GetLastWin32Error())
  }
  $acting = [System.Security.Principal.WindowsIdentity]::Impersonate($token)
  try {
    $who = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $results = @(Report-Opens)
  } finally {
    $acting.Undo()
  }
  Write-Output ('USER ' + $who)
  $results | ForEach-Object { Write-Output $_ }
  Write-Output 'DONE'
} finally {
  Remove-LocalUser -Name $account
}
