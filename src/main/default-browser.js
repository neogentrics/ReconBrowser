// Whether this computer opens web addresses with Recon Browser, and making it so.
//
// Windows keeps that choice where only its own Settings can change it. Electron's
// setAsDefaultProtocolClient writes an older key there, and isDefaultProtocolClient reads
// the same key back, so together they reported "done" when nothing had changed (#56). On
// Windows the program that really handles the address is asked for, and the button opens
// Windows Settings.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const SETTINGS = 'ms-settings:defaultapps';
const PROTOCOLS = ['http', 'https'];

/** Did the installer register Recon Browser for everyone on this computer? */
function registeredForEveryone(env) {
  const reg = path.win32.join(env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe');
  const args = ['query', 'HKLM\\Software\\RegisteredApplications', '/v', 'ReconBrowser', '/reg:64'];
  return new Promise(resolve => execFile(reg, args, { windowsHide: true }, err => resolve(!err)));
}

/** A path as one spelling, so a short (RUNNER~1) and a long one compare as the same file. */
function spelled(file) {
  let full = file;
  try { full = fs.realpathSync.native(file); } catch { /* not there: compared as written */ }
  return path.win32.normalize(full).toLowerCase();
}

function createDefaultBrowser({
  app, shell, platform = process.platform, execPath = process.execPath, env = process.env,
  forEveryone = () => registeredForEveryone(env)
}) {
  async function status() {
    try {
      if (platform !== 'win32') return app.isDefaultProtocolClient('http');
      for (const protocol of PROTOCOLS) {
        const handler = await app.getApplicationInfoForProtocol(`${protocol}://`);
        if (spelled(handler.path) !== spelled(execPath)) return false;
      }
      return true;
    } catch {
      return false; // Windows rejects the question when nothing handles the address
    }
  }

  /** 'done', 'settings' (the person finishes it there), 'portable' or 'failed'. */
  async function set() {
    try {
      if (platform !== 'win32') {
        const done = PROTOCOLS.map(protocol => app.setAsDefaultProtocolClient(protocol));
        return done.every(Boolean) ? 'done' : 'failed';
      }
      // The portable copy isn't registered, so Windows Settings wouldn't list it
      if (env.PORTABLE_EXECUTABLE_FILE) return 'portable';
      const whose = await forEveryone() ? 'registeredAppMachine' : 'registeredAppUser';
      await shell.openExternal(`${SETTINGS}?${whose}=ReconBrowser`);
      return 'settings';
    } catch (err) {
      console.error('[Recon System] Failed to set the default browser:', err);
      return 'failed';
    }
  }

  return { status, set };
}

module.exports = { createDefaultBrowser };
