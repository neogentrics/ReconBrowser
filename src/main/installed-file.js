'use strict';

/**
 * Says "Recon Browser is installed here", so the other Recon Towers apps can list it and start
 * it when it isn't running. Their apps panel reads `installed/<id>.json` in the App Link folder.
 * Spec: docs/design/the-suite.md in rt-story-tracker.
 *
 * The file holds no secrets: the app's id, name and version, and the path to start it. It is
 * written each time the browser starts, from an installed copy only (a run from the source has
 * no real program to start). The Windows installer writes it too, and removes it when the app
 * is uninstalled but not when it is updated (build/installer.nsh). On macOS and Linux a copy
 * can be left behind; the readers delete a file whose program is gone.
 */

const fs = require('node:fs');
const path = require('node:path');

const ID = 'recon-browser';
const NAME = 'Recon Browser';
const PROTOCOL = 1;
const FOLDER = 'installed';
const MAX_PATH = 1024;

/**
 * What starts this copy. On a Mac the .app, for an AppImage the AppImage (not the program
 * unpacked inside it), for the Windows portable copy the portable .exe (its own program runs
 * from a temporary folder), otherwise the program itself.
 */
function launchPathFor({ execPath, env = process.env, platform = process.platform }) {
  if (platform === 'win32' && env.PORTABLE_EXECUTABLE_FILE) return env.PORTABLE_EXECUTABLE_FILE;
  if (platform === 'linux' && env.APPIMAGE) return env.APPIMAGE;
  if (platform === 'darwin') {
    const at = execPath.search(/\.app(\/|$)/i);
    return at >= 0 ? execPath.slice(0, at + 4) : execPath;
  }
  return execPath;
}

/** Writes the file whole, or not at all. Returns false when the path isn't one a reader accepts. */
function writeInstalled(shared, { version, launch }, { platform = process.platform } = {}) {
  if (typeof launch !== 'string' || !path.isAbsolute(launch) || launch.length > MAX_PATH) return false;
  if (platform === 'win32' && !/\.exe$/i.test(launch)) return false;
  const dir = path.join(shared, FOLDER);
  const file = path.join(dir, `${ID}.json`);
  const text = `${JSON.stringify({ id: ID, name: NAME, version: String(version ?? ''), launch, protocol: PROTOCOL }, null, 2)}\n`;
  try {
    if (fs.readFileSync(file, 'utf8') === text) return true;
  } catch {
    // Not there yet, or unreadable: written below
  }
  fs.mkdirSync(dir, { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, text);
  fs.renameSync(temp, file);
  return true;
}

/** For the browser's start. Never throws: not being listed must not stop the browser. */
function recordInstalled({ app, shared, env = process.env, platform = process.platform, execPath = process.execPath }) {
  if (!app.isPackaged) return false;
  try {
    return writeInstalled(shared, { version: app.getVersion(), launch: launchPathFor({ execPath, env, platform }) }, { platform });
  } catch (err) {
    console.warn('[App Link] Could not write the installed file:', err.message);
    return false;
  }
}

module.exports = { ID, launchPathFor, recordInstalled, writeInstalled };
