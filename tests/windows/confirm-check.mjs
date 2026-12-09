// Windows: the code behind "confirm it's you", without its two dialogs.
//
//   node tests/windows/confirm-check.mjs             what Windows Hello says here
//   node tests/windows/confirm-check.mjs --accounts  also checks sign-ins against two
//                                                    temporary accounts (administrator;
//                                                    they are removed again)
//
// A person has to try the Hello and sign-in dialogs themselves: see docs/CLAUDE-LINK.md.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { PRELUDE, runScript, askWindows } = require('../../src/main/local-control/win-confirm');

if (process.platform !== 'win32') {
  console.log('SKIPPED: this test is only for Windows.');
  process.exit(0);
}

let failures = 0;
const check = (ok, what, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? `  [${detail}]` : ''}`);
};

const run = async (lines) => {
  const result = await runScript([PRELUDE, ...lines, ''].join('\n'), { timeout: 90_000 });
  const found = Object.fromEntries(result.out.split(/\r?\n/).filter(l => l.includes('=')).map(l => {
    const at = l.indexOf('=');
    return [l.slice(0, at), l.slice(at + 1).trim()];
  }));
  return { ...result, found };
};
const why = (result) => result.err.trim().split(/\r?\n/).slice(0, 3).join(' ') || `exit ${result.code}`;

// 1. The script PowerShell is given compiles, and Windows Hello can be asked about
const base = await run(["Write-Output 'LOADED=yes'", 'Load-Hello', "Write-Output ('AVAILABILITY=' + (Get-Availability))"]);
check(base.found.LOADED === 'yes', 'the sign-in code compiles', base.found.LOADED ? '' : why(base));
check(Boolean(base.found.AVAILABILITY), 'Windows says whether Hello is set up', base.found.AVAILABILITY || why(base));

// 2. The Hello prompt tied to a window. Only where Hello can't be used, so nothing is shown.
if (base.found.AVAILABILITY && base.found.AVAILABILITY !== 'Available') {
  const asked = await run([
    "Add-Type -Name Desk -Namespace Rb -MemberDefinition '[DllImport(\"user32.dll\")] public static extern System.IntPtr GetDesktopWindow();'",
    'Load-Hello',
    "Write-Output ('ANSWER=' + (Request-Hello ([Rb.Desk]::GetDesktopWindow()) 'test'))"
  ]);
  // Not judged: where this can't be shown, the app goes on to the password dialog
  console.log(`INFO  asking Hello for a window here answers: ${asked.found.ANSWER || why(asked)}`);
}

// 3. Judging what the sign-in dialog hands back
if (process.argv.includes('--accounts')) {
  const result = await run([
    "Add-Type -TypeDefinition @'",
    'using System;',
    'using System.Runtime.InteropServices;',
    'public static class RbPack {',
    '  [DllImport("credui.dll", SetLastError = true, CharSet = CharSet.Unicode)]',
    '  public static extern bool CredPackAuthenticationBuffer(int flags, string user, string password, IntPtr packed, ref int size);',
    '}',
    "'@",
    // The same kind of sealed buffer the Windows dialog returns
    'function Judge([string]$user, [string]$password, $expected) {',
    '  $size = 0',
    '  [void][RbPack]::CredPackAuthenticationBuffer(0, "$env:COMPUTERNAME\\$user", $password, [IntPtr]::Zero, [ref]$size)',
    '  $buffer = [Runtime.InteropServices.Marshal]::AllocCoTaskMem($size)',
    '  if (-not [RbPack]::CredPackAuthenticationBuffer(0, "$env:COMPUTERNAME\\$user", $password, $buffer, [ref]$size)) { return "no-buffer" }',
    '  try { [ReconSignIn]::CheckBuffer($buffer, [uint32]$size, $expected) } finally { [Runtime.InteropServices.Marshal]::FreeCoTaskMem($buffer) }',
    '}',
    '$bytes = New-Object byte[] 18',
    '[System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)',
    "$password = 'Aa1!' + [Convert]::ToBase64String($bytes)",
    "$with = 'rbconfirm' + (Get-Random -Minimum 1000 -Maximum 9999)",
    "$without = 'rbblank' + (Get-Random -Minimum 1000 -Maximum 9999)",
    'New-LocalUser -Name $with -Password (ConvertTo-SecureString $password -AsPlainText -Force) -AccountNeverExpires | Out-Null',
    'try {',
    '  New-LocalUser -Name $without -NoPassword -AccountNeverExpires | Out-Null',
    '  try {',
    "    foreach ($name in $with, $without) { Add-LocalGroupMember -SID 'S-1-5-32-545' -Member $name }",
    '    $sid = (Get-LocalUser -Name $with).SID',
    '    $blank = (Get-LocalUser -Name $without).SID',
    '    $me = [System.Security.Principal.WindowsIdentity]::GetCurrent().User',
    "    Write-Output ('RIGHT=' + (Judge $with $password $sid))",
    "    Write-Output ('WRONG=' + (Judge $with ($password + 'x') $sid))",
    "    Write-Output ('OTHER=' + (Judge $with $password $me))",
    "    Write-Output ('BLANK=' + (Judge $without '' $blank))",
    '  } finally { Remove-LocalUser -Name $without }',
    '} finally { Remove-LocalUser -Name $with }'
  ]);
  const said = (name) => result.found[name] || why(result);
  check(result.found.RIGHT === 'verified', 'the right password for the expected account is accepted', said('RIGHT'));
  check(result.found.WRONG === 'failed', 'a wrong password is refused', said('WRONG'));
  check(result.found.OTHER === 'failed', 'another account’s right password is refused', said('OTHER'));
  check(['nopassword', 'failed'].includes(result.found.BLANK), 'an account with no password does not count', said('BLANK'));
}

// 4. When nothing can be shown or the run is stopped, the answer is never "verified"
const stopped = new AbortController();
stopped.abort();
check(await askWindows(null, { signal: stopped.signal }) === 'unavailable', 'a stopped question is not a yes');

console.log(failures ? `\n${failures} check(s) FAILED` : '\nNo check failed');
process.exit(failures ? 1 : 0);
