'use strict';

/**
 * Locks down the Windows named pipe.
 *
 * Node (through libuv) creates pipes without PIPE_REJECT_REMOTE_CLIENTS and with
 * Windows' default security, which lets Everyone open a pipe for reading and does
 * not shut out other computers. Node has no way to change that, so after the pipe
 * is made, Windows PowerShell replaces its access list: no network logons, and
 * only this account and the system. The result is read back and checked. If any
 * of it fails, Claude link does not start.
 */

const path = require('node:path');
const { spawn } = require('node:child_process');

const NETWORK_SID = 'S-1-5-2';
const SYSTEM_SID = 'S-1-5-18';
const PREFIX = '\\\\.\\pipe\\';
const TIMEOUT = 20_000;

/** One statement to a line: PowerShell runs them as it reads them. */
function lockScript(pipeName) {
  if (!/^[a-z0-9-]{1,200}$/.test(pipeName)) throw new Error('unexpected pipe name');
  return [
    "$ErrorActionPreference = 'Stop'",
    "$rights = [System.IO.Pipes.PipeAccessRights]'ReadWrite, ChangePermissions'",
    `$pipe = New-Object System.IO.Pipes.NamedPipeClientStream('.', '${pipeName}', $rights, [System.IO.Pipes.PipeOptions]::None, [System.Security.Principal.TokenImpersonationLevel]::Anonymous, [System.IO.HandleInheritability]::None)`,
    '$pipe.Connect(5000)',
    '$me = [System.Security.Principal.WindowsIdentity]::GetCurrent().User',
    `$network = New-Object System.Security.Principal.SecurityIdentifier('${NETWORK_SID}')`,
    `$system = New-Object System.Security.Principal.SecurityIdentifier('${SYSTEM_SID}')`,
    '$security = New-Object System.IO.Pipes.PipeSecurity',
    '$security.SetAccessRuleProtection($true, $false)',
    "$security.AddAccessRule((New-Object System.IO.Pipes.PipeAccessRule($network, 'FullControl', 'Deny')))",
    "$security.AddAccessRule((New-Object System.IO.Pipes.PipeAccessRule($me, 'FullControl', 'Allow')))",
    "$security.AddAccessRule((New-Object System.IO.Pipes.PipeAccessRule($system, 'FullControl', 'Allow')))",
    '$pipe.SetAccessControl($security)',
    "Write-Output ('USER ' + $me.Value)",
    "$pipe.GetAccessControl().GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier]) | ForEach-Object { Write-Output ('RULE ' + $_.AccessControlType + ' ' + $_.IdentityReference.Value) }",
    '$pipe.Dispose()',
    "Write-Output 'DONE'",
    ''
  ].join('\r\n');
}

function readReport(output) {
  const lines = String(output).split(/\r?\n/).map(l => l.trim());
  return {
    user: lines.find(l => l.startsWith('USER '))?.slice(5) || null,
    rules: lines.filter(l => l.startsWith('RULE ')).map((l) => {
      const [, type, sid] = l.split(' ');
      return { type, sid };
    }),
    done: lines.includes('DONE')
  };
}

/** True only for: network logons denied, and nobody allowed but this account and the system. */
function isLocked({ user, rules, done }) {
  if (!done || !user) return false;
  const allowed = rules.filter(r => r.type === 'Allow').map(r => r.sid);
  return rules.some(r => r.type === 'Deny' && r.sid === NETWORK_SID) &&
    allowed.includes(user) &&
    allowed.every(sid => sid === user || sid === SYSTEM_SID);
}

// Named by its full path, so nothing on PATH can stand in for it
const powershell = (env) => path.win32.join(env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

/**
 * Without the module path of whatever started the app. Started from PowerShell 7,
 * the app would hand Windows PowerShell modules it can't load; without the
 * variable it uses its own.
 */
function powershellEnv(env) {
  return Object.fromEntries(Object.entries(env).filter(([name]) => name.toLowerCase() !== 'psmodulepath'));
}

function runPowerShell(script, { env = process.env, timeout = TIMEOUT } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(powershell(env), ['-NoProfile', '-NonInteractive', '-Command', '-'],
      { windowsHide: true, env: powershellEnv(env) });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('PowerShell did not finish in time')); }, timeout);
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', () => { clearTimeout(timer); resolve({ out, err }); });
    child.stdin.end(script);
  });
}

async function lockPipe(endpoint, { run = runPowerShell } = {}) {
  const { out, err } = await run(lockScript(endpoint.slice(PREFIX.length)));
  const report = readReport(out);
  if (!isLocked(report)) {
    throw new Error(String(err || '').trim().split(/\r?\n/)[0] || 'the pipe’s access list could not be confirmed');
  }
  return report;
}

module.exports = { lockPipe, lockScript, readReport, isLocked, runPowerShell, powershellEnv, NETWORK_SID, SYSTEM_SID };
