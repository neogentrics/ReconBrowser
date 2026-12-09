'use strict';

/**
 * "Is it really you?", asked by Windows before Claude link is turned on.
 *
 * Windows Hello (PIN, fingerprint or face) when it is set up. When it isn't,
 * Windows' own sign-in dialog for the account the browser runs as. Windows
 * PowerShell does the asking, in a process that ends with the answer. All that
 * comes back to the browser is one word.
 *
 * The password is never read: the sign-in dialog returns a sealed buffer, which
 * is handed straight back to Windows to check (LsaLogonUser) and then wiped. It
 * is never unpacked, turned into text, written or logged.
 */

const { spawn } = require('node:child_process');
const path = require('node:path');
const { powershellEnv } = require('./win-pipe');

const TIMEOUT = 3 * 60_000;
const VERDICTS = new Set(['verified', 'cancelled', 'failed', 'nopassword', 'unavailable']);

// Plain ASCII: PowerShell reads the script in the console's code page
const TITLE = 'Recon Browser';
const MESSAGE = 'Confirm that it is you to turn on Claude link.';

/** Compiled by PowerShell. Also loaded by tests/windows/confirm-check.mjs. */
const SOURCE = `
using System;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.WindowsRuntime;
using System.Security.Principal;

public static class ReconSignIn {
  [ComImport, Guid("39E050C3-4E74-441A-8DC0-B81104DF949C"), InterfaceType(ComInterfaceType.InterfaceIsIInspectable)]
  private interface IUserConsentVerifierInterop {
    IntPtr RequestVerificationForWindowAsync(IntPtr window, [MarshalAs(UnmanagedType.HString)] string message, [In] ref Guid riid);
  }

  /** Windows Hello's prompt, in front of the browser window. Returns its pending answer. */
  public static object AskHello(Type verifier, IntPtr window, string message, Guid riid) {
    var factory = (IUserConsentVerifierInterop)WindowsRuntimeMarshal.GetActivationFactory(verifier);
    IntPtr pending = factory.RequestVerificationForWindowAsync(window, message, ref riid);
    try { return Marshal.GetObjectForIUnknown(pending); } finally { Marshal.Release(pending); }
  }

  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  private struct CredUiInfo { public int Size; public IntPtr Parent; public string Message; public string Caption; public IntPtr Banner; }
  [StructLayout(LayoutKind.Sequential)] private struct LsaString { public ushort Length; public ushort MaximumLength; public IntPtr Buffer; }
  [StructLayout(LayoutKind.Sequential)] private struct Luid { public uint Low; public int High; }
  [StructLayout(LayoutKind.Sequential)] private struct TokenSource { [MarshalAs(UnmanagedType.ByValArray, SizeConst = 8)] public byte[] Name; public Luid Id; }
  [StructLayout(LayoutKind.Sequential)] private struct QuotaLimits {
    public IntPtr PagedPool, NonPagedPool, MinimumWorkingSet, MaximumWorkingSet, Pagefile; public long Time;
  }

  [DllImport("credui.dll", CharSet = CharSet.Unicode)]
  private static extern int CredUIPromptForWindowsCredentials(ref CredUiInfo info, int authError, ref uint package,
    IntPtr inBuffer, uint inSize, out IntPtr outBuffer, out uint outSize, ref int save, int flags);
  [DllImport("secur32.dll")] private static extern int LsaConnectUntrusted(out IntPtr lsa);
  [DllImport("secur32.dll")] private static extern int LsaDeregisterLogonProcess(IntPtr lsa);
  [DllImport("secur32.dll")] private static extern int LsaLookupAuthenticationPackage(IntPtr lsa, ref LsaString name, out uint package);
  [DllImport("secur32.dll")] private static extern int LsaFreeReturnBuffer(IntPtr buffer);
  [DllImport("secur32.dll")] private static extern int LsaLogonUser(IntPtr lsa, ref LsaString origin, int type, uint package,
    IntPtr info, uint size, IntPtr groups, ref TokenSource source, out IntPtr profile, out uint profileSize, out Luid logon,
    out IntPtr token, out QuotaLimits quotas, out int subStatus);
  [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  private static extern bool LogonUser(string user, string domain, string password, int type, int provider, out IntPtr token);
  [DllImport("kernel32.dll")] private static extern bool CloseHandle(IntPtr handle);
  [DllImport("ole32.dll")] private static extern void CoTaskMemFree(IntPtr memory);

  private static LsaString Text(string value) {
    var s = new LsaString();
    s.Buffer = Marshal.StringToHGlobalAnsi(value);
    s.Length = (ushort)value.Length;
    s.MaximumLength = (ushort)(value.Length + 1);
    return s;
  }

  private static uint Negotiate(IntPtr lsa) {
    var name = Text("Negotiate");
    uint package;
    try {
      if (LsaLookupAuthenticationPackage(lsa, ref name, out package) != 0) throw new InvalidOperationException("no sign-in package");
    } finally { Marshal.FreeHGlobal(name.Buffer); }
    return package;
  }

  /** An account with no password accepts an empty one, so its "yes" proves nothing. */
  private static bool HasNoPassword(SecurityIdentifier account) {
    string[] name = account.Translate(typeof(NTAccount)).Value.Split(new[] { '\\\\' }, 2);
    IntPtr token;
    if (LogonUser(name[name.Length - 1], name.Length > 1 ? name[0] : ".", "", 3, 0, out token)) { CloseHandle(token); return true; }
    return Marshal.GetLastWin32Error() == 1327; // blank passwords are not allowed this way
  }

  /** Asks Windows whether the sealed buffer signs in the expected account. */
  private static string Check(IntPtr lsa, uint package, IntPtr buffer, uint size, SecurityIdentifier expected) {
    var origin = Text("ReconBrowser");
    var source = new TokenSource();
    source.Name = new byte[] { 82, 101, 99, 111, 110, 0, 0, 0 };
    IntPtr profile, token; uint profileSize; Luid logon; QuotaLimits quotas; int subStatus;
    try {
      int status = LsaLogonUser(lsa, ref origin, 2, package, buffer, size, IntPtr.Zero, ref source,
        out profile, out profileSize, out logon, out token, out quotas, out subStatus);
      if (profile != IntPtr.Zero) LsaFreeReturnBuffer(profile);
      if (status != 0) return "failed";
      try {
        using (var who = new WindowsIdentity(token)) { if (!who.User.Equals(expected)) return "failed"; }
      } finally { CloseHandle(token); }
    } finally { Marshal.FreeHGlobal(origin.Buffer); }
    return HasNoPassword(expected) ? "nopassword" : "verified";
  }

  /** For the test, which makes its own buffers for accounts it creates. */
  public static string CheckBuffer(IntPtr buffer, uint size, SecurityIdentifier expected) {
    IntPtr lsa;
    if (LsaConnectUntrusted(out lsa) != 0) return "unavailable";
    try { return Check(lsa, Negotiate(lsa), buffer, size, expected); }
    finally { LsaDeregisterLogonProcess(lsa); }
  }

  /** Windows' own sign-in dialog, for the account this runs as. Three tries. */
  public static string AskPassword(IntPtr window, string caption, string message) {
    var me = WindowsIdentity.GetCurrent().User;
    IntPtr lsa;
    if (LsaConnectUntrusted(out lsa) != 0) return "unavailable";
    try {
      var info = new CredUiInfo();
      info.Size = Marshal.SizeOf(typeof(CredUiInfo));
      info.Parent = window;
      info.Caption = caption;
      info.Message = message;
      uint negotiate = Negotiate(lsa);
      int wrong = 0;
      for (int attempt = 0; attempt < 3; attempt++) {
        IntPtr buffer; uint size; int save = 0; uint package = negotiate;
        // 0x200: only the current account is offered
        int asked = CredUIPromptForWindowsCredentials(ref info, wrong, ref package, IntPtr.Zero, 0, out buffer, out size, ref save, 0x200);
        if (asked == 1223) return "cancelled";
        if (asked != 0) return "unavailable";
        string verdict;
        try { verdict = Check(lsa, package, buffer, size, me); }
        finally {
          for (int i = 0; i < size; i++) Marshal.WriteByte(buffer, i, 0);
          CoTaskMemFree(buffer);
        }
        if (verdict != "failed") return verdict;
        wrong = 1326; // Windows then says the sign-in was wrong
      }
      return "failed";
    } finally { LsaDeregisterLogonProcess(lsa); }
  }
}
`;

/** PowerShell that loads the code above and Windows Hello's own types. */
const PRELUDE = [
  "$ErrorActionPreference = 'Stop'",
  "Add-Type -TypeDefinition @'",
  SOURCE.trim(),
  "'@",
  'function Load-Hello {',
  '  Add-Type -AssemblyName System.Runtime.WindowsRuntime',
  '  $script:verifier = [Windows.Security.Credentials.UI.UserConsentVerifier,Windows.Security.Credentials.UI,ContentType=WindowsRuntime]',
  "  $script:asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]",
  '}',
  'function Wait-For($pending, [type]$kind) {',
  '  $task = $script:asTask.MakeGenericMethod($kind).Invoke($null, @($pending))',
  '  $task.Wait() | Out-Null',
  '  $task.Result',
  '}',
  'function Get-Availability {',
  '  Wait-For ($script:verifier::CheckAvailabilityAsync()) ([Windows.Security.Credentials.UI.UserConsentVerifierAvailability,Windows.Security.Credentials.UI,ContentType=WindowsRuntime])',
  '}',
  'function Request-Hello([IntPtr]$window, [string]$message) {',
  '  $result = [Windows.Security.Credentials.UI.UserConsentVerificationResult,Windows.Security.Credentials.UI,ContentType=WindowsRuntime]',
  '  $operation = [Windows.Foundation.IAsyncOperation`1,Windows.Foundation,ContentType=WindowsRuntime].MakeGenericType($result)',
  '  Wait-For ([ReconSignIn]::AskHello($script:verifier, $window, $message, $operation.GUID)) $result',
  '}'
].join('\n');

/** @param {bigint|number} [hwnd]  the browser window, so the prompt opens in front of it */
function confirmScript(hwnd = 0) {
  const handle = BigInt(hwnd);
  return [
    PRELUDE,
    `$window = [IntPtr]::new([long]${handle})`,
    `$title = '${TITLE}'`,
    `$message = '${MESSAGE}'`,
    "$verdict = 'none'",
    'try {',
    '  Load-Hello',
    "  if (\"$(Get-Availability)\" -eq 'Available') {",
    '    $answer = "$(Request-Hello $window $message)"',
    "    if ($answer -eq 'Verified') { $verdict = 'verified' }",
    "    elseif ($answer -eq 'Canceled') { $verdict = 'cancelled' }",
    // Only "Hello can't be used" goes on to the password dialog
    "    elseif (@('DeviceNotPresent', 'NotConfiguredForUser', 'DisabledByPolicy', 'DeviceBusy') -notcontains $answer) { $verdict = 'failed' }",
    '  }',
    '} catch {',
    // Hello can't be asked on this computer: the password dialog is a full check too
    "  $verdict = 'none'",
    '}',
    "if ($verdict -eq 'none') { $verdict = [ReconSignIn]::AskPassword($window, $title, $message) }",
    "Write-Output ('RESULT ' + $verdict)",
    ''
  ].join('\n');
}

/** Only a clean run that says exactly one known word counts. */
function readVerdict(out, code) {
  const said = String(out).split(/\r?\n/).map(l => l.trim()).filter(l => l.startsWith('RESULT ')).map(l => l.slice(7));
  return code === 0 && said.length === 1 && VERDICTS.has(said[0]) ? said[0] : 'unavailable';
}

/** The browser window's handle as a number, or 0 when there is none to give. */
function handleOf(win) {
  try {
    const bytes = win.getNativeWindowHandle();
    return bytes.length >= 8 ? bytes.readBigUInt64LE() : BigInt(bytes.readUInt32LE());
  } catch {
    return 0n;
  }
}

/** Runs a script given on standard input, whole, in Windows PowerShell. */
function runScript(script, { env = process.env, timeout = TIMEOUT, signal } = {}) {
  // Named by its full path, so nothing on PATH can stand in for it
  const shell = path.win32.join(env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return new Promise((resolve) => {
    let out = '';
    let err = '';
    let done = false;
    const finish = (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      resolve({ out, err, code });
    };
    let child;
    const stop = () => {
      child?.kill();
      finish(null);
    };
    const timer = setTimeout(stop, timeout);
    if (signal?.aborted) return finish(null);
    try {
      child = spawn(shell, ['-NoProfile', '-NonInteractive', '-Command', '& ([scriptblock]::Create([Console]::In.ReadToEnd()))'],
        { windowsHide: true, env: powershellEnv(env) });
    } catch (e) {
      err = e.message;
      return finish(null);
    }
    signal?.addEventListener('abort', stop, { once: true });
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.stdin.on('error', () => {});
    child.on('error', (e) => { err += e.message; finish(null); });
    child.on('close', finish);
    child.stdin.end(script);
  });
}

/** One of VERDICTS. Anything that goes wrong is 'unavailable'. */
async function askWindows(win, { signal, run = runScript } = {}) {
  try {
    const { out, err, code } = await run(confirmScript(handleOf(win)), { signal });
    const verdict = readVerdict(out, code);
    if (verdict === 'unavailable' && !signal?.aborted) {
      console.error('[Claude link] Windows could not ask:', String(err).trim().split(/\r?\n/)[0] || 'no answer');
    }
    return verdict;
  } catch (err) {
    console.error('[Claude link] Windows could not ask:', err.message);
    return 'unavailable';
  }
}

module.exports = { askWindows, confirmScript, readVerdict, handleOf, runScript, PRELUDE, SOURCE };
